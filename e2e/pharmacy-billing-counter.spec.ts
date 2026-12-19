import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';
import { makePrescription } from './pharmacy-billing-rx';
import {
  ensureProfile,
  post,
  stockMedicines,
  type StockedMedicine,
} from './pharmacy-billing-setup';

/**
 * Pharmacy billing W4: the counter. Words come from the copy file. Screenshots of the layout go to
 * test-results/ (git-ignored) at 1366x768 and 390 wide.
 */
const c = copy.pharmacy.billing.counter;
let admin: Awaited<ReturnType<typeof signedIn>>;
let pharmacist: Awaited<ReturnType<typeof signedIn>>;
let meds: Record<string, StockedMedicine>;

const PCM = 'Paracetamol 500 mg Tablet';
const ALP = 'Alprazolam 0.25 mg Tablet';
const NOGST = 'Vitamin C 500 mg Tablet';
const EMPTY = 'Cefixime 200 mg Tablet';
const CTZ = 'Fexofenadine 120 mg Tablet';
const LOT = 'Ambroxol 30 mg Tablet';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  pharmacist = await signedIn(browser, 'pharmacist');
  await ensureProfile(admin.page);
  meds = await stockMedicines(admin.page, [
    { label: PCM, abbr: 'PCM' },
    { label: ALP, abbr: 'ALP', schedule: 'H1' },
    { label: NOGST, abbr: 'VTC', gstRateBp: null },
    { label: EMPTY, abbr: 'CFX', packs: 0 },
    { label: CTZ, abbr: 'FXF' },
    { label: LOT, abbr: 'AMB' },
  ]);
});
test.afterAll(async () => {
  await admin.close();
  await pharmacist.close();
});

async function openCounter(page: Page) {
  await page.goto('/app/pharmacy/counter', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pb-search')).toBeVisible();
}

async function addByName(page: Page, name: string) {
  await page.getByTestId('pb-search').fill(name.slice(0, 12));
  await page.getByTestId('pb-result').filter({ hasText: name }).first().click();
  await expect(page.getByTestId('pb-line').filter({ hasText: name })).toBeVisible();
  // the bill is worked out by the API: wait for it before amounts are typed
  await expect(page.getByTestId('pb-total')).toBeVisible();
}

const fillMode = (page: Page, code: string) =>
  page
    .getByTestId(`pb-pay-${code}`)
    .locator('xpath=ancestor::div[contains(@class,"pb-pay-amount")]')
    .getByRole('button', { name: c.pay.fill });

test('first layout: a cash sale of one strip, screenshots at 1366x768 and 390 wide', async () => {
  const page = admin.page;
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  const med = meds[PCM]!;
  await page.setViewportSize({ width: 1366, height: 768 });
  await openCounter(page);
  await page.screenshot({ path: 'test-results/w4-counter-1366x768-empty.png' });
  await addByName(page, med.name);
  await expect(page.getByTestId('pb-total')).toBeVisible();
  // Rate is the price of ONE unit without GST (a 100 rupee strip at 5 percent: 95.24)
  await expect(page.getByTestId('pb-line').filter({ hasText: med.name })).toContainText('95.24');
  // expiry in the Indian order
  await expect(page.getByTestId('pb-line').filter({ hasText: med.name })).toContainText(
    '31/12/2031',
  );
  await fillMode(page, 'CASH').click();
  // the totals, the payment and the button are seen at once, without scrolling
  await expect(page.getByTestId('pb-make-bill')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'test-results/w4-counter-1366x768-basket.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/w4-counter-390-basket.png', fullPage: true });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-done')).toBeVisible();
  await page.screenshot({ path: 'test-results/w4-counter-1366x768-done.png' });
  expect(await page.getByTestId('pb-done-number').textContent()).toMatch(/^PB\//);
  expect(problems).toEqual([]);
});

test('a strip and loose tablets in one bill, paid in cash', async () => {
  const page = admin.page;
  const med = meds[PCM]!;
  await openCounter(page);
  await addByName(page, med.name);
  const line = page.getByTestId('pb-line').filter({ hasText: med.name });
  await line.getByRole('combobox').selectOption('LOOSE');
  await line.getByTestId('pb-qty').fill('3');
  await expect(page.getByTestId('pb-total')).toContainText('30.00');
  await fillMode(page, 'CASH').click();
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-done')).toBeVisible();
});

test('split payment: cash and UPI, the UPI needs its reference', async () => {
  const page = admin.page;
  await openCounter(page);
  await addByName(page, meds[PCM]!.name);
  await expect(page.getByTestId('pb-total')).toContainText('100.00');
  await page.getByTestId('pb-pay-CASH').fill('40');
  await page.getByTestId('pb-pay-UPI').fill('60');
  await expect(page.getByTestId('pb-ref-UPI')).toBeVisible();
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-submit-error')).toContainText(
    copy.pharmacy.billing.errors.reasons.REFERENCE_REQUIRED as string,
  );
  await page.getByTestId('pb-ref-UPI').fill('UPI4821937');
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-done')).toBeVisible();
});

test('a price change needs a reason; the discount is shown to the admin and hidden from the pharmacist', async () => {
  const page = admin.page;
  await openCounter(page);
  await addByName(page, meds[PCM]!.name);
  await page.getByRole('button', { name: c.basket.more }).click();
  await expect(page.getByLabel(c.basket.discountLabel)).toBeVisible();
  await page.getByLabel(/New price for one/).fill('90');
  await fillMode(page, 'CASH').click();
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-submit-error')).toContainText(c.submit.reasonNeeded);
  await page.getByLabel(c.basket.priceReason).fill('strip is slightly damaged');
  await expect(page.getByTestId('pb-total')).toContainText('90.00');
  await fillMode(page, 'CASH').click();
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-done')).toBeVisible();

  const other = pharmacist.page;
  await openCounter(other);
  await addByName(other, meds[PCM]!.name);
  // the pharmacist may change a price (their role has it) but has no discount right
  await other.getByRole('button', { name: c.basket.more }).click();
  await expect(other.getByLabel(/New price for one/)).toBeVisible();
  await expect(other.getByLabel(c.basket.discountLabel)).toHaveCount(0);
  await expect(other.getByLabel(c.extras.billDiscount)).toHaveCount(0);
});

test('a Schedule H1 medicine asks for the register before the bill is made', async () => {
  const page = admin.page;
  await openCounter(page);
  await addByName(page, meds[ALP]!.name);
  await fillMode(page, 'CASH').click();
  await page.getByTestId('pb-make-bill').click();
  const dialog = page.getByTestId('pb-register');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(c.register.patientName).fill('Kavya Menon');
  await dialog.getByLabel(c.register.patientAddress).fill('12 Market Road, Bengaluru');
  await dialog.getByLabel(c.register.prescriberName).fill('Dr Prakash Hegde');
  await dialog.getByLabel(c.register.prescriberRegNo).fill('KMC41234');
  await dialog.getByLabel(c.register.rxDate).fill('2026-12-07');
  await dialog.getByTestId('pb-register-save').click();
  await expect(page.getByTestId('pb-done')).toBeVisible();
});

test('two quick clicks on Make the bill send one request and make one bill', async () => {
  const page = admin.page;
  await openCounter(page);
  await addByName(page, meds[PCM]!.name);
  await fillMode(page, 'CASH').click();
  let posts = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/billing\/sales$/.test(r.url())) posts += 1;
  });
  await page.getByTestId('pb-make-bill').dblclick();
  await expect(page.getByTestId('pb-done')).toBeVisible();
  expect(posts).toBe(1);
});

test('a lost answer locks the basket; Check again asks with the same key and makes no second bill', async () => {
  const page = admin.page;
  const mineCount = async () =>
    (
      (await (await page.request.get('/api/staff/pharmacy/billing/sales/mine')).json()) as {
        total: number;
      }
    ).total;
  const before = await mineCount();
  await openCounter(page);
  await addByName(page, meds[PCM]!.name);
  await fillMode(page, 'CASH').click();
  const keys: string[] = [];
  let lost = false;
  await page.route(/\/billing\/sales$/, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().postDataJSON().idempotencyKey);
    if (!lost) {
      lost = true;
      // the API makes the bill, the answer never reaches the browser
      await route.fetch();
      return route.abort('failed');
    }
    return route.continue();
  });
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-submit-error')).toContainText(c.submit.unsure);
  await expect(page.getByTestId('pb-search')).toBeDisabled();
  await expect(page.getByTestId('pb-qty')).toBeDisabled();
  await expect(page.getByTestId('pb-make-bill')).toHaveText(c.submit.checkAgain);
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-done')).toBeVisible();
  await expect(page.getByText(c.done.replay)).toBeVisible();
  await page.unroute(/\/billing\/sales$/);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  expect(await mineCount()).toBe(before + 1);
});

test('Bill this brings the medicines by id with the prescribed quantity, and the pharmacist can change it', async ({
  browser,
}) => {
  const page = admin.page;
  const made = await makePrescription(browser, page, [
    // 1 tablet, 3 times a day, 5 days = 15 tablets
    {
      medicineId: meds[CTZ]!.id,
      dose: '1 tablet',
      frequency: 'Three times a day',
      duration: '5 days',
    },
    // a quantity that cannot be read: starts at one
    { medicineId: meds[LOT]!.id, dose: '5 ml', frequency: 'Before food', duration: 'till review' },
  ]);
  await page.goto(`/app/pharmacy/counter?rx=${made.consultationId}`, { waitUntil: 'networkidle' });
  const first = page.getByTestId('pb-line').filter({ hasText: meds[CTZ]!.name });
  await expect(first).toBeVisible();
  await expect(first.getByTestId('pb-qty')).toHaveValue('15');
  await expect(first.getByRole('combobox', { name: /Unit/ })).toHaveValue('LOOSE');
  const second = page.getByTestId('pb-line').filter({ hasText: meds[LOT]!.name });
  await expect(second.getByTestId('pb-qty')).toHaveValue('1');
  await expect(page.getByTestId('pb-prescription-banner')).toContainText(meds[LOT]!.name);
  await expect(page.getByTestId('pb-prescription-banner')).not.toContainText(meds[CTZ]!.name);
  // the pharmacist can still change it
  await first.getByTestId('pb-qty').fill('10');
  await expect(first.getByTestId('pb-qty')).toHaveValue('10');
  await expect(page.getByTestId('pb-total')).toBeVisible();
});

test('Bill this fills the basket with every sellable medicine and says exactly why the others are left out', async ({
  browser,
}) => {
  const page = admin.page;
  const made = await makePrescription(browser, page, [
    { medicineId: meds[PCM]!.id, dose: '1 tablet', frequency: 'Once a day', duration: '15 days' },
    {
      medicineId: meds[CTZ]!.id,
      dose: '1 tablet',
      frequency: 'Three times a day',
      duration: '10 days',
    },
    { medicineId: meds[NOGST]!.id, dose: '1 tablet', frequency: 'Twice a day', duration: '5 days' },
    { medicineId: meds[EMPTY]!.id, dose: '1 tablet', frequency: 'Twice a day', duration: '5 days' },
  ]);
  await page.goto(`/app/pharmacy/counter?rx=${made.consultationId}`, { waitUntil: 'networkidle' });
  const pcm = page.getByTestId('pb-line').filter({ hasText: meds[PCM]!.name });
  await expect(pcm.getByTestId('pb-qty')).toHaveValue('15');
  await expect(pcm.getByTestId('pb-line-prescribed')).toContainText(/1 tablet.*15 days/);
  const ctz = page.getByTestId('pb-line').filter({ hasText: meds[CTZ]!.name });
  await expect(ctz.getByTestId('pb-qty')).toHaveValue('30');
  await expect(page.getByTestId('pb-line')).toHaveCount(2);
  const skipped = page.getByTestId('pb-rx-skipped');
  await expect(skipped).toContainText(
    `${meds[NOGST]!.name}: GST rate not set. Ask your pharmacy admin to set it.`,
  );
  await expect(skipped).toContainText(`${meds[EMPTY]!.name}: out of stock at this branch`);
  await expect(skipped.locator('li')).toHaveCount(2);
  // the old generic sentence is gone
  await expect(page.getByText('or were already dealt with')).toHaveCount(0);
});

test('Change batch lists the batches with expiry and stock, and the bill is made from the chosen one', async () => {
  const page = admin.page;
  // a second, later batch of the same medicine (the first one expires 12/2031)
  const stamp = Date.now().toString(36);
  const suppliers = (await (await page.request.get('/api/staff/pharmacy/suppliers')).json()) as {
    items: Array<{ id: string }>;
  };
  await post(page, '/api/staff/pharmacy/stock/receipts', {
    supplierId: suppliers.items[0]!.id,
    supplierInvoiceNo: `INV/B${stamp}`,
    receivedDate: new Date().toISOString().slice(0, 10),
    idempotencyKey: `e2e-batch-${stamp}`,
    lines: [
      {
        medicineId: meds[PCM]!.id,
        batchNumber: `LATE${stamp.slice(-4).toUpperCase()}`,
        expiry: '06/2033',
        enteredUnit: 'PACK',
        enteredQuantity: 5,
        freeQuantity: 0,
        enteredPricePaise: 5_000,
        mrpPerPackPaise: 10_000,
      },
    ],
  });
  await openCounter(page);
  await addByName(page, meds[PCM]!.name);
  const line = page.getByTestId('pb-line').filter({ hasText: meds[PCM]!.name });
  // by default the earliest expiry
  await expect(line.locator('.pb-line-name')).toContainText('31/12/2031');
  await line.getByTestId('pb-batch-toggle').click();
  const select = line.getByTestId('pb-batch-select');
  await expect(select.locator('option')).toHaveCount(3);
  const options = await select.locator('option').allTextContents();
  expect(options[0]).toBe(c.basket.batchMenu.automatic);
  expect(options[1]).toContain('31/12/2031');
  expect(options[1]).toMatch(/in stock/);
  await select.selectOption({ index: 2 });
  // the quote is worked out again with that batch (the menu itself also lists the date, so look at the line name)
  await expect(line.locator('.pb-line-name')).toContainText('30/06/2033');
  await expect(page.getByTestId('pb-total')).toContainText('100.00');
  await fillMode(page, 'CASH').click();
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-done')).toBeVisible();
});

test('a medicine without GST or without stock is not added; clicking it says why', async () => {
  const page = admin.page;
  await openCounter(page);
  for (const [label, note, said] of [
    [NOGST, c.search.gstNotSet, 'its GST rate is not set'],
    [EMPTY, c.search.outOfStock, 'out of stock at this branch'],
  ] as const) {
    await page.getByTestId('pb-search').fill(label.slice(0, 12));
    const result = page.getByTestId('pb-result').filter({ hasText: meds[label]!.code });
    await expect(result).toHaveAttribute('aria-disabled', 'true');
    await expect(result).toContainText(note);
    // Playwright treats aria-disabled as disabled; a person can press it, so the press is forced
    await result.click({ force: true });
    await expect(page.getByTestId('pb-blocked')).toContainText(said);
    await expect(page.getByTestId('pb-line')).toHaveCount(0);
  }
  // the pharmacy admin may set GST: the message has a link to the bulk GST box
  await page.getByTestId('pb-search').fill(NOGST.slice(0, 12));
  await page.getByTestId('pb-result').filter({ hasText: meds[NOGST]!.code }).click({ force: true });
  await expect(
    page.getByTestId('pb-blocked').getByRole('link', { name: c.search.setGst }),
  ).toHaveAttribute('href', /tab=medicines#missing-gst/);
});

test('a pharmacist is told to ask the pharmacy admin when GST is not set', async () => {
  const page = pharmacist.page;
  await openCounter(page);
  await page.getByTestId('pb-search').fill(NOGST.slice(0, 12));
  await page.getByTestId('pb-result').filter({ hasText: meds[NOGST]!.code }).click({ force: true });
  await expect(page.getByTestId('pb-blocked')).toContainText(c.search.askAdmin);
  await expect(page.getByTestId('pb-blocked').getByRole('link')).toHaveCount(0);
});

test('on a phone To pay with Make the bill stay at the bottom, with no sideways scrolling', async () => {
  const page = admin.page;
  await page.setViewportSize({ width: 390, height: 844 });
  await openCounter(page);
  await addByName(page, meds[PCM]!.name);
  await expect(page.getByTestId('pb-bottom-bar')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('pb-bottom-total')).toContainText('100.00');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await page.getByTestId('pb-pay-CASH').scrollIntoViewIfNeeded();
  await fillMode(page, 'CASH').click();
  await page.getByTestId('pb-make-bill-bar').click();
  await expect(page.getByTestId('pb-done')).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
});

test('a person without sales rights cannot open the counter', async ({ browser }) => {
  const who = await signedIn(browser, 'reception');
  await who.page.goto('/app/pharmacy/counter');
  await expect(who.page).toHaveURL(/no-permission/);
  await who.close();
});
