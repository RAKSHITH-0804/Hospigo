import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';
import { ensureProfile, stockMedicines, type StockedMedicine } from './pharmacy-billing-setup';

/**
 * Pharmacy billing W4: the counter. Words come from the copy file. Screenshots of the layout go to
 * test-results/ (git-ignored) at 1366x768 and 390 wide.
 */
const c = copy.pharmacy.billing.counter;
let admin: Awaited<ReturnType<typeof signedIn>>;
let meds: Record<string, StockedMedicine>;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  await ensureProfile(admin.page);
  meds = await stockMedicines(admin.page, [
    { label: 'Paracetamol 500 mg Tablet', abbr: 'PCM' },
    { label: 'Alprazolam 0.25 mg Tablet', abbr: 'ALP', schedule: 'H1' },
  ]);
});
test.afterAll(async () => {
  await admin.close();
});

async function addByName(page: Page, name: string) {
  await page.getByTestId('pb-search').fill(name.slice(0, 12));
  await page.getByTestId('pb-result').filter({ hasText: name }).first().click();
  await expect(page.getByTestId('pb-line').filter({ hasText: name })).toBeVisible();
}

test('first layout: a cash sale of one strip, screenshots at 1366x768 and 390 wide', async () => {
  const page = admin.page;
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  const med = meds['Paracetamol 500 mg Tablet']!;
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/app/pharmacy/counter', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pb-search')).toBeVisible();
  await page.screenshot({ path: 'test-results/w4-counter-1366x768-empty.png' });
  await addByName(page, med.name);
  await expect(page.getByTestId('pb-total')).toBeVisible();
  // Rate is the price of ONE unit without GST (a 100 rupee strip at 5 percent: 95.24)
  await expect(page.getByTestId('pb-line').filter({ hasText: med.name })).toContainText('95.24');
  // the totals, the payment and the button are seen at once, without scrolling
  await expect(page.getByTestId('pb-make-bill')).toBeInViewport({ ratio: 1 });
  await page.getByTestId('pb-pay-CASH').fill('0');
  await page
    .getByTestId('pb-pay-CASH')
    .locator('xpath=ancestor::div[contains(@class,"pb-pay-amount")]')
    .getByRole('button', { name: c.pay.fill })
    .click();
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
