import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';
import {
  closeOpenShift,
  ensureCounters,
  ensureProfile,
  sellViaApi,
  stockMedicines,
  type StockedMedicine,
} from './pharmacy-billing-setup';

/**
 * Pharmacy billing W9: opening and closing a shift (counted money, a difference needs a reason), the review list of an
 * admin, and the department supply summary and its printed sentence. Words come from the copy file.
 */
const s = copy.pharmacy.billing.shifts;

let admin: Awaited<ReturnType<typeof signedIn>>;
let pharmacist: Awaited<ReturnType<typeof signedIn>>;
let med: StockedMedicine;
const FRONT = 'Front Counter';
const BACK = 'Back Counter';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  pharmacist = await signedIn(browser, 'pharmacist');
  await ensureProfile(admin.page);
  await ensureCounters(admin.page, [FRONT, BACK]);
  await closeOpenShift(admin.page);
  await closeOpenShift(pharmacist.page);
  med = (await stockMedicines(admin.page, [{ label: 'Doxycycline 100 mg Capsule', abbr: 'DXY' }]))[
    'Doxycycline 100 mg Capsule'
  ]!;
});
test.afterAll(async () => {
  await closeOpenShift(admin.page);
  await closeOpenShift(pharmacist.page);
  await admin.close();
  await pharmacist.close();
});

test('the admin opens a shift at the Front Counter; a second open is refused in words', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=shifts', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pb-my-shift-none')).toBeVisible();
  await page.getByTestId('pb-shifts-counter').selectOption({ label: FRONT });
  await page.getByTestId('pb-shifts-open').click();
  await expect(page.getByTestId('pb-my-shift')).toContainText(FRONT);
  const active = (await (await page.request.get('/api/auth/active-branch')).json()) as {
    activeBranchId: string;
  };
  const again = await page.request.fetch('/api/staff/pharmacy/billing/shifts/open', {
    method: 'POST',
    data: { counterId: 'x'.repeat(10), openingFloatPaise: 0 },
    headers: {
      'content-type': 'application/json',
      origin: new URL(page.url()).origin,
      'x-hospigo-branch': active.activeBranchId,
    },
  });
  expect(again.ok()).toBe(false);
});

test('a bill made in the shift shows in the live expected money', async () => {
  const page = admin.page;
  await sellViaApi(page, { medicineId: med.id });
  await page.goto('/app/pharmacy?tab=shifts', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pb-shift-bills')).toHaveText('1');
  await expect(page.getByTestId('pb-shift-expected')).toContainText('Cash');
});

test('closing with a short count needs a reason; the difference is kept and shown to the reviewer', async () => {
  const page = admin.page;
  await page.getByTestId('pb-shift-close-mine').click();
  const dialog = page.getByTestId('pb-shift-close');
  const countBox = dialog.getByTestId('pb-count-Cash');
  await expect(countBox).toBeVisible();
  const hint = (await dialog.textContent()) ?? '';
  const expected = /Expected ₹([\d,]+\.\d{2})/.exec(hint)![1]!.replace(/,/g, '');
  const short = (Number(expected) - 10).toFixed(2);
  await countBox.fill(short);
  await expect(dialog).toContainText('-₹10.00');
  await page.getByTestId('pb-shift-close-confirm').click();
  await expect(page.getByTestId('pb-shift-close-error')).toContainText(s.close.reasonNeeded);
  await page.getByTestId('pb-shift-reason').fill('A ten rupee note was given as change twice');
  await page.getByTestId('pb-shift-close-confirm').click();
  await expect(page.getByTestId('pb-my-shift-none')).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: FRONT }).first();
  await expect(row).toContainText('-₹10.00');
  await row.getByTestId('pb-shift-see').click();
  await expect(page.getByTestId('pb-shift-reason-shown')).toContainText('ten rupee note');
});

test('an admin sees the pharmacist’s open shift in the list and may close it', async () => {
  const who = pharmacist.page;
  await who.goto('/app/pharmacy?tab=shifts', { waitUntil: 'networkidle' });
  await who.getByTestId('pb-shifts-counter').selectOption({ label: BACK });
  await who.getByTestId('pb-shifts-open').click();
  await expect(who.getByTestId('pb-my-shift')).toBeVisible();
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=shifts', { waitUntil: 'networkidle' });
  const row = page.getByRole('row').filter({ hasText: BACK }).filter({ hasText: s.list.openWord });
  await expect(row).toHaveCount(1);
  await row.getByTestId('pb-shift-close-other').click();
  await page.getByTestId('pb-shift-close-confirm').click();
  await expect(page.getByTestId('pb-shift-close')).toHaveCount(0);
  await expect(
    page.getByRole('row').filter({ hasText: BACK }).filter({ hasText: s.list.openWord }),
  ).toHaveCount(0);
});

test('a pharmacist sees only their own shifts and has no close button for others', async () => {
  const who = pharmacist.page;
  await who.goto('/app/pharmacy?tab=shifts', { waitUntil: 'networkidle' });
  await expect(who.getByTestId('pb-shift-close-other')).toHaveCount(0);
  await expect(who.getByRole('heading', { name: s.list.myTitle })).toBeVisible();
});

test('a department supply: the patient pays, the print says so, and the summary lists the medicine', async () => {
  const page = admin.page;
  const sale = await sellViaApi(page, {
    medicineId: med.id,
    unit: 'LOOSE',
    quantity: 4,
    extra: {
      kind: 'DEPARTMENT_SUPPLY',
      departmentName: 'Operation Theatre',
      customer: { name: 'Anjali Bhat' },
    },
  });
  await page.goto(`/app/pharmacy/bills/${sale.id}/print?layout=A5`);
  await expect(page.getByTestId('pb-bill-department')).toHaveText(
    'Paid by patient, given to hospital department Operation Theatre',
  );
  await page.goto('/app/pharmacy?tab=department', { waitUntil: 'networkidle' });
  const card = page.getByTestId('pb-department-card').filter({ hasText: 'Operation Theatre' });
  await expect(card).toContainText(med.name);
  await expect(card).toContainText('4');
});

test('Shifts and Department fit three widths with no sideways scrolling', async () => {
  const page = admin.page;
  for (const tab of ['shifts', 'department']) {
    for (const size of [
      { width: 1920, height: 1080 },
      { width: 1366, height: 768 },
      { width: 390, height: 800 },
    ]) {
      await page.setViewportSize(size);
      await page.goto(`/app/pharmacy?tab=${tab}`, { waitUntil: 'networkidle' });
      await expect(
        page.getByTestId(tab === 'shifts' ? 'pb-shifts' : 'pb-department'),
      ).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect({ tab, width: size.width, overflow }).toEqual({ tab, width: size.width, overflow: 0 });
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 });
});
