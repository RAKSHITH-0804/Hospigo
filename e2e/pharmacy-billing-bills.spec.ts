import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';
import {
  ensureProfile,
  sellViaApi,
  stockMedicines,
  type MadeSale,
  type StockedMedicine,
} from './pharmacy-billing-setup';

/**
 * Pharmacy billing W5: the Bills tab, My bills for a pharmacist, and the printed bill in A4, A5 and plain text.
 * Words come from the copy file.
 */
const bills = copy.pharmacy.billing.bills;
const WIDTHS = [
  { name: 'wide', width: 1920, height: 1080 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'phone', width: 390, height: 800 },
];

let admin: Awaited<ReturnType<typeof signedIn>>;
let pharmacist: Awaited<ReturnType<typeof signedIn>>;
let med: StockedMedicine;
let adminBill: MadeSale;
let pharmacistBill: MadeSale;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  pharmacist = await signedIn(browser, 'pharmacist');
  await ensureProfile(admin.page);
  med = (await stockMedicines(admin.page, [{ label: 'Azithromycin 250 mg Tablet', abbr: 'AZT' }]))[
    'Azithromycin 250 mg Tablet'
  ]!;
  adminBill = await sellViaApi(admin.page, { medicineId: med.id, unit: 'LOOSE', quantity: 5 });
  pharmacistBill = await sellViaApi(pharmacist.page, { medicineId: med.id });
});
test.afterAll(async () => {
  await admin.close();
  await pharmacist.close();
});

test('the admin finds a bill by its number, opens it and sees the rate of one unit without GST', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=bills', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-bills-search').fill(adminBill.saleNumber);
  const row = page.getByRole('row').filter({ hasText: adminBill.saleNumber });
  await expect(row).toHaveCount(1);
  await row.getByTestId('pb-bill-open').click();
  const detail = page.getByTestId('pb-bill-detail');
  await expect(detail).toBeVisible();
  // 5 loose tablets at 10.00 (MRP of a strip 100.00 / 10) with 5% GST: rate 9.52 for one tablet, amount 50.00
  await expect(detail).toContainText('9.52');
  await expect(page.getByTestId('pb-bill-total')).toContainText('50.00');
  await expect(detail).toContainText('31/12/2031');
});

test('the Bills tab fits three widths with no sideways scrolling', async () => {
  const page = admin.page;
  for (const size of WIDTHS) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto('/app/pharmacy?tab=bills', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('pb-bills')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect({ size: size.name, overflow }).toEqual({ size: size.name, overflow: 0 });
  }
  await page.setViewportSize({ width: 1366, height: 768 });
});

test('the printed bill: the business name (not the hospital), rate per unit, and DUPLICATE on the second print', async () => {
  const page = admin.page;
  await page.goto(`/app/pharmacy/bills/${adminBill.id}/print?layout=A4`);
  const sheet = page.getByTestId('pb-bill-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Lakeview Pharmacy Traders' })).toBeVisible();
  await expect(page.getByTestId('pb-bill-number')).toHaveText(adminBill.saleNumber);
  await expect(sheet).toContainText('₹9.52');
  await expect(page.getByTestId('pb-bill-grand')).toContainText('50.00');
  await expect(page.getByTestId('pb-bill-duplicate')).toHaveCount(0);
  await page.goto(`/app/pharmacy/bills/${adminBill.id}/print?layout=A5`);
  await expect(page.getByTestId('pb-bill-duplicate')).toBeVisible();
});

test('the plain text bill is monospace and never wider than its box', async () => {
  const page = admin.page;
  await page.goto(`/app/pharmacy/bills/${adminBill.id}/print?layout=TEXT`);
  const pre = page.getByTestId('pb-bill-text');
  await expect(pre).toBeVisible();
  await expect(pre).toContainText(adminBill.saleNumber);
  const font = await pre.evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font.toLowerCase()).toMatch(/mono|consolas|courier/);
  // a character is the same width everywhere, so the widest line fits the box built from the setting
  const fits = await pre.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  expect(fits).toBe(true);
  const box = await pre.boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.width).toBeLessThanOrEqual(viewport.width);
});

test('a pharmacist sees only My bills, can print their own bill and not the admin’s', async () => {
  const page = pharmacist.page;
  await page.goto('/app/pharmacy?tab=bills', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: bills.mineTitle })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: pharmacistBill.saleNumber })).toHaveCount(1);
  await expect(page.getByRole('row').filter({ hasText: adminBill.saleNumber })).toHaveCount(0);
  await page.goto(`/app/pharmacy/bills/${pharmacistBill.id}/print?layout=A5`);
  await expect(page.getByTestId('pb-bill-sheet')).toBeVisible();
  await page.goto(`/app/pharmacy/bills/${adminBill.id}/print?layout=A5`);
  await expect(page.getByTestId('pb-bill-sheet')).toHaveCount(0);
  await expect(page.getByText(bills.print.notReady)).toBeVisible();
});

test('reception cannot open a bill print page', async ({ browser }) => {
  const who = await signedIn(browser, 'reception');
  await who.page.goto(`/app/pharmacy/bills/${adminBill.id}/print`);
  await expect(who.page).toHaveURL(/no-permission/);
  await who.close();
});
