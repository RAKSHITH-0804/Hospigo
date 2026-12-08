import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';
import { ensureProfile, stockMedicines, type StockedMedicine } from './pharmacy-billing-setup';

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

test('a medicine without GST or without stock cannot be added', async () => {
  const page = admin.page;
  await openCounter(page);
  for (const [label, note] of [
    [NOGST, c.search.gstNotSet],
    [EMPTY, c.search.outOfStock],
  ] as const) {
    await page.getByTestId('pb-search').fill(label.slice(0, 12));
    const result = page.getByTestId('pb-result').filter({ hasText: meds[label]!.code });
    await expect(result).toBeDisabled();
    await expect(result).toContainText(note);
  }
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
