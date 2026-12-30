import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';
import {
  ensureProfile,
  post,
  stockMedicines,
  type StockedMedicine,
} from './pharmacy-billing-setup';

/**
 * Pharmacy negative stock: billing continues when the shelf count is short. 20 tablets are entered, the patient needs
 * 30: the counter shows the amber notice and the bill is made; the stock list shows the negative with a badge; the
 * dashboard counts it; a Schedule H1 medicine is refused with a clear reason; receiving the goods fixes it.
 */
const c = copy.pharmacy.billing.counter;
const stockCopy = copy.pharmacy.stock;
let admin: Awaited<ReturnType<typeof signedIn>>;
let meds: Record<string, StockedMedicine>;

const DOLO = 'Dolo 650 Tablet';
const ALP = 'Alprazolam 0.25 mg Tablet';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  await ensureProfile(admin.page);
  meds = await stockMedicines(admin.page, [
    { label: DOLO, abbr: 'DLO', packs: 2 },
    { label: ALP, abbr: 'ALP', schedule: 'H1', packs: 1 },
  ]);
});
test.afterAll(async () => {
  await admin.close();
});

async function addLoose(page: Page, medicine: { name: string; code: string }, quantity: string) {
  // by code: earlier runs leave medicines of the same name, some with stock
  const { name, code } = medicine;
  await page.goto('/app/pharmacy/counter', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-search').fill(code);
  await page.getByTestId('pb-result').filter({ hasText: code }).first().click();
  const line = page.getByTestId('pb-line').filter({ hasText: name });
  await expect(line).toBeVisible();
  await line.getByRole('combobox').selectOption('LOOSE');
  await line.getByTestId('pb-qty').fill(quantity);
  return line;
}

test('20 are entered and the patient needs 30: an amber notice, and the bill is made', async () => {
  const page = admin.page;
  const med = meds[DOLO]!;
  await addLoose(page, med, '30');
  const notice = page.getByTestId('pb-not-entered');
  await expect(notice).toContainText('Only 20 tablets are entered in stock');
  await expect(notice).toContainText('The other 10 tablets go out as stock not yet entered.');
  await expect(notice).toContainText('The bill continues. Stock will show');
  await expect(page.getByTestId('pb-total')).toContainText('30');
  await page
    .getByTestId('pb-pay-CASH')
    .locator('xpath=ancestor::div[contains(@class,"pb-pay-amount")]')
    .getByRole('button', { name: c.pay.fill })
    .click();
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-done')).toBeVisible();
});

test('the stock list shows the negative in red with a Negative stock badge, and the filter finds it', async () => {
  const page = admin.page;
  const med = meds[DOLO]!;
  await page.goto('/app/pharmacy?tab=stock&filter=negative', { waitUntil: 'networkidle' });
  const row = page.getByRole('row').filter({ hasText: med.code });
  await expect(row).toBeVisible();
  await expect(row.getByText(stockCopy.shelf.negative)).toBeVisible();
  await expect(row.locator('[data-negative="true"]')).toBeVisible();
  // an ordinary medicine is not in this list
  await expect(page.getByRole('row').filter({ hasText: meds[ALP]!.code })).toHaveCount(0);
});

test('the dashboard says how many medicines have negative stock, with a Receive goods action', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy', { waitUntil: 'networkidle' });
  const line = page.getByTestId('pd-negative');
  await expect(line).toContainText(/(\d+ medicines have|1 medicine has) negative stock/);
  await expect(
    line.getByRole('link', { name: copy.pharmacy.dashboard.negative.action }),
  ).toHaveAttribute('href', /tab=stock&filter=negative/);
});

test('the stock value report counts the negative and leaves it out of the value', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=reports', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-report-select').selectOption('stock-value');
  await expect(page.getByTestId('pb-report-negative')).toContainText(/negative stock/);
  await expect(page.getByRole('row').filter({ hasText: meds[DOLO]!.name })).toHaveCount(0);
});

test('a Schedule H1 medicine cannot be sold beyond the stock entered: a clear reason, and the bill is not made', async () => {
  const page = admin.page;
  const med = meds[ALP]!;
  // 10 are entered; 11 are asked
  await addLoose(page, med, '11');
  await expect(page.getByTestId('pb-line-problem')).toContainText(
    'Schedule H1 and X medicines are sold only from stock that is entered',
  );
  await expect(page.getByTestId('pb-done')).toHaveCount(0);
});

test('receiving the goods offsets it: the negative is cleared and the list no longer shows it', async () => {
  const page = admin.page;
  const med = meds[DOLO]!;
  const stamp = Date.now().toString(36);
  const suppliers = (await (await page.request.get('/api/staff/pharmacy/suppliers')).json()) as {
    items: Array<{ id: string }>;
  };
  // the preview says what the receipt will clear
  const line = {
    medicineId: med.id,
    batchNumber: `NEG${stamp.slice(-4).toUpperCase()}`,
    expiry: '12/2032',
    enteredUnit: 'PACK',
    enteredQuantity: 10,
    freeQuantity: 0,
    enteredPricePaise: 5_000,
    mrpPerPackPaise: 10_000,
  };
  const preview = await post<{ lines: Array<{ negativeUnits: number; unitsAfterOffset: number }> }>(
    page,
    '/api/staff/pharmacy/stock/receipts/preview',
    { lines: [line] },
  );
  expect(preview.lines[0]).toMatchObject({ negativeUnits: 10, unitsAfterOffset: 90 });
  const saved = await post<{ negativeCleared?: Array<{ units: number }> }>(
    page,
    '/api/staff/pharmacy/stock/receipts',
    {
      supplierId: suppliers.items[0]!.id,
      supplierInvoiceNo: `INV/N${stamp}`,
      receivedDate: new Date().toISOString().slice(0, 10),
      idempotencyKey: `e2e-neg-${stamp}`,
      lines: [line],
    },
  );
  expect(saved.negativeCleared?.[0]?.units).toBe(10);
  await page.goto('/app/pharmacy?tab=stock&filter=negative', { waitUntil: 'networkidle' });
  await expect(page.getByRole('row').filter({ hasText: med.code })).toHaveCount(0);
});
