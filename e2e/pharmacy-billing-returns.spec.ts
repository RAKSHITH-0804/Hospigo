import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';
import {
  ensureProfile,
  sellViaApi,
  stockMedicines,
  type MadeSale,
  type StockedMedicine,
} from './pharmacy-billing-setup';

/**
 * Pharmacy billing W8: returns from a bill, the refund the API asks for, the credit note, the over-return message and
 * the approval message. Words come from the copy file.
 */
const r = copy.pharmacy.billing.returns;
const p = r.page;

let admin: Awaited<ReturnType<typeof signedIn>>;
let pharmacist: Awaited<ReturnType<typeof signedIn>>;
let med: StockedMedicine;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  pharmacist = await signedIn(browser, 'pharmacist');
  await ensureProfile(admin.page);
  med = (await stockMedicines(admin.page, [{ label: 'Losartan 50 mg Tablet', abbr: 'LOS' }]))[
    'Losartan 50 mg Tablet'
  ]!;
});
test.afterAll(async () => {
  await admin.close();
  await pharmacist.close();
});

async function openReturn(page: Page, sale: MadeSale) {
  await page.goto(`/app/pharmacy/returns/new?sale=${sale.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pb-return')).toBeVisible();
}

test('return a whole strip: the API asks for a refund of 100, given by UPI with its reference', async () => {
  const page = admin.page;
  const sale = await sellViaApi(page, { medicineId: med.id });
  // reach the return from the bill itself
  await page.goto('/app/pharmacy?tab=bills', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-bills-search').fill(sale.saleNumber);
  await page
    .getByRole('row')
    .filter({ hasText: sale.saleNumber })
    .getByTestId('pb-bill-open')
    .click();
  await page.getByTestId('pb-return-bill').click();
  await expect(page.getByTestId('pb-return')).toBeVisible();
  await page.getByTestId('pb-return-qty').fill('1');
  await page.getByTestId('pb-return-reason').fill('Doctor changed the medicine');
  await page.getByTestId('pb-return-continue').click();
  await expect(page.getByTestId('pb-refund-due')).toContainText('100.00');
  await page.getByTestId('pb-refund-UPI').fill('100');
  await page.getByTestId('pb-return-make').click();
  await expect(page.getByTestId('pb-return-error')).toContainText(
    copy.pharmacy.billing.errors.reasons.REFERENCE_REQUIRED as string,
  );
  await page.getByTestId('pb-refund-ref-UPI').fill('UPI5521308');
  await page.getByTestId('pb-return-make').click();
  await expect(page.getByTestId('pb-return-done')).toBeVisible();
  await expect(page.getByTestId('pb-return-number')).toContainText('CN/');
  const href = (await page.getByTestId('pb-return-print').getAttribute('href'))!;
  await page.goto(href);
  await expect(page.getByTestId('pb-credit-note-total')).toContainText('100.00');
  await expect(page.getByTestId('pb-credit-note-sheet')).toContainText('Lakeview Pharmacy Traders');
  await expect(page.getByTestId('pb-credit-note-sheet')).toContainText(p.restock);
});

test('return 2 loose tablets of 5: a refund of 20, in cash', async () => {
  const page = admin.page;
  const sale = await sellViaApi(page, { medicineId: med.id, unit: 'LOOSE', quantity: 5 });
  await openReturn(page, sale);
  await page.getByRole('combobox', { name: new RegExp(p.columns.unit) }).selectOption('LOOSE');
  await page.getByTestId('pb-return-qty').fill('2');
  await page.getByTestId('pb-return-reason').fill('Bought too many');
  await page.getByTestId('pb-return-continue').click();
  await expect(page.getByTestId('pb-refund-due')).toContainText('20.00');
  await page.getByTestId('pb-refund-CASH').fill('20');
  await page.getByTestId('pb-return-make').click();
  await expect(page.getByTestId('pb-return-done')).toBeVisible();
  // the second visit shows what is already returned
  await openReturn(page, sale);
  await expect(page.getByTestId('pb-return')).toContainText(p.earlier);
});

test('returning more than was sold says how many are left', async () => {
  const page = admin.page;
  const sale = await sellViaApi(page, { medicineId: med.id, unit: 'LOOSE', quantity: 3 });
  await openReturn(page, sale);
  await page.getByTestId('pb-return-qty').fill('4');
  await page.getByTestId('pb-return-reason').fill('Mistake');
  await page.getByTestId('pb-return-continue').click();
  await expect(page.getByTestId('pb-return-problem')).toContainText('3');
});

test('a refund that is not the exact amount is refused and a return needs a reason', async () => {
  const page = admin.page;
  const sale = await sellViaApi(page, { medicineId: med.id });
  await openReturn(page, sale);
  await page.getByTestId('pb-return-qty').fill('1');
  await page.getByTestId('pb-return-continue').click();
  await expect(page.getByTestId('pb-return-error')).toContainText(p.needReason);
  await page.getByTestId('pb-return-reason').fill('Wrong strength');
  await page.getByTestId('pb-return-continue').click();
  await page.getByTestId('pb-refund-CASH').fill('60');
  await page.getByTestId('pb-return-make').click();
  await expect(page.getByTestId('pb-return-error')).toContainText('100.00');
});

test('when the hospital asks for an approver, a pharmacist is told in words', async () => {
  // a pharmacist opens only the bills they made themselves
  const sale = await sellViaApi(pharmacist.page, { medicineId: med.id });
  const page = admin.page;
  const active = (await (await page.request.get('/api/auth/active-branch')).json()) as {
    activeBranchId: string;
  };
  const set = async (on: boolean) => {
    const res = await page.request.fetch('/api/staff/pharmacy/billing/billing-settings', {
      method: 'PUT',
      data: { returnNeedsApproval: on },
      headers: {
        'content-type': 'application/json',
        origin: new URL(page.url()).origin,
        'x-hospigo-branch': active.activeBranchId,
      },
    });
    expect(res.ok()).toBeTruthy();
  };
  await set(true);
  try {
    const who = pharmacist.page;
    await openReturn(who, sale);
    await who.getByTestId('pb-return-qty').fill('1');
    await who.getByTestId('pb-return-reason').fill('Changed mind');
    await who.getByTestId('pb-return-continue').click();
    await expect(who.getByTestId('pb-return-error')).toContainText(
      copy.pharmacy.billing.errors.reasons.RETURN_NEEDS_APPROVAL as string,
    );
  } finally {
    await set(false);
  }
});

test('the Returns tab lists the credit notes and fits a phone', async () => {
  const page = admin.page;
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/app/pharmacy?tab=returns', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pb-returns')).toBeVisible();
  await expect(page.getByTestId('pb-credit-note-print').first()).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await page.setViewportSize({ width: 1366, height: 768 });
});

test('a person without the right to return cannot open the return page', async ({ browser }) => {
  const who = await signedIn(browser, 'reception');
  await who.page.goto('/app/pharmacy/returns/new?sale=abc');
  await expect(who.page).toHaveURL(/no-permission/);
  await who.close();
});
