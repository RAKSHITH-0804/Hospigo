import { expect, test } from '@playwright/test';
import { signedIn } from './helpers';
import {
  ensureProfile,
  sellViaApi,
  stockMedicines,
  type StockedMedicine,
} from './pharmacy-billing-setup';

/**
 * Pharmacy billing: the department supply summary and its printed sentence. (The shift screens were hidden from the web on
 * 9 Dec 2026; their backend stays dormant, so there is nothing of them to test here.)
 */
let admin: Awaited<ReturnType<typeof signedIn>>;
let med: StockedMedicine;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  await ensureProfile(admin.page);
  med = (await stockMedicines(admin.page, [{ label: 'Doxycycline 100 mg Capsule', abbr: 'DXY' }]))[
    'Doxycycline 100 mg Capsule'
  ]!;
});
test.afterAll(async () => {
  await admin.close();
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

test('To departments fits three widths with no sideways scrolling', async () => {
  const page = admin.page;
  for (const size of [
    { width: 1920, height: 1080 },
    { width: 1366, height: 768 },
    { width: 390, height: 800 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/app/pharmacy?tab=department', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('pb-department')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect({ width: size.width, overflow }).toEqual({ width: size.width, overflow: 0 });
  }
  await page.setViewportSize({ width: 1366, height: 768 });
});
