import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';
import { ensureProfile, stockMedicines, type StockedMedicine } from './pharmacy-billing-setup';
import { personNameFor, runTail } from './realistic';

/**
 * Pharmacy billing W6: customers with credit, a credit sale that stops at the limit, dues with ageing, a payment in
 * two modes (oldest bill first), the receipt and the Excel file. Words come from the copy file.
 */
const cust = copy.pharmacy.billing.credit.customers;
const WIDTHS = [
  { name: 'wide', width: 1920, height: 1080 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'phone', width: 390, height: 800 },
];

let admin: Awaited<ReturnType<typeof signedIn>>;
let med: StockedMedicine;
const tail = runTail();
const customerName = personNameFor(`ipd${tail}`);

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  await ensureProfile(admin.page);
  med = (await stockMedicines(admin.page, [{ label: 'Ibuprofen 400 mg Tablet', abbr: 'IBU' }]))[
    'Ibuprofen 400 mg Tablet'
  ]!;
});
test.afterAll(async () => {
  await admin.close();
});

async function sellOnCredit(page: Page, expectDone: boolean) {
  await page.goto('/app/pharmacy/counter', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-search').fill(med.name.slice(0, 12));
  await page.getByTestId('pb-result').filter({ hasText: med.code }).click();
  await expect(page.getByTestId('pb-total')).toBeVisible();
  await page
    .getByRole('button', { name: copy.pharmacy.billing.counter.customer.modes.staff })
    .click();
  await page.getByTestId('pb-customer-search').fill(customerName.split(' ')[0]!);
  await page.getByTestId('pb-customer-result').filter({ hasText: customerName }).click();
  await expect(page.getByTestId('pb-customer-picked')).toContainText(customerName);
  await expect(page.getByTestId('pb-credit')).toContainText('100.00');
  await page.getByTestId('pb-make-bill').click();
  if (expectDone) {
    await expect(page.getByTestId('pb-done')).toBeVisible();
    await expect(page.getByText(copy.pharmacy.billing.counter.done.due)).toBeVisible();
  }
}

test('the admin adds an IPD customer and marks credit with a limit of 150 rupees', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=customers', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-customer-add').click();
  const form = page.getByTestId('pb-customer-form');
  await form.getByLabel(cust.form.type).selectOption('IPD');
  await form.getByLabel(cust.form.name).fill(customerName);
  await form.getByLabel(cust.form.ipdRef).fill(`ADM-${tail}`);
  await form.getByTestId('pb-customer-credit').check();
  await form.getByTestId('pb-customer-limit').fill('150');
  await form.getByTestId('pb-customer-save').click();
  await expect(form).toHaveCount(0);
  await page.getByRole('searchbox', { name: cust.search }).fill(customerName);
  const row = page.getByRole('row').filter({ hasText: customerName });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('150.00');
});

test('the admin finds a staff member by name and adds them as a customer (no staff-list right needed)', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=customers', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-customer-add').click();
  const form = page.getByTestId('pb-customer-form');
  await form.getByLabel(cust.form.type).selectOption('STAFF');
  const answered = page.waitForResponse(/\/billing\/customers\/staff-search/);
  await form.getByTestId('pb-customer-find').fill('Arjun');
  expect((await answered).status()).toBe(200);
  const result = form.getByRole('button').filter({ hasText: 'Arjun Reddy' });
  await expect(result).toBeVisible();
  // only the name and the staff code are shown, never an email or phone
  await expect(result).not.toContainText('@');
  await result.click();
  await form.getByTestId('pb-customer-save').click();
  // a rerun on the same data finds the person already added: the answer is a sentence, not a crash
  await Promise.race([
    form.waitFor({ state: 'detached' }),
    form.getByRole('alert').first().waitFor({ state: 'visible' }),
  ]);
  await page.goto('/app/pharmacy?tab=customers', { waitUntil: 'networkidle' });
  await page.getByRole('searchbox', { name: cust.search }).fill('Arjun Reddy');
  await expect(page.getByRole('row').filter({ hasText: 'Arjun Reddy' })).toHaveCount(1);
});

test('a credit sale of 100 goes through; a second one is stopped at the limit with the amounts in words', async () => {
  const page = admin.page;
  await sellOnCredit(page, true);
  await sellOnCredit(page, false);
  await expect(page.getByTestId('pb-submit-error')).toContainText('150.00');
  await expect(page.getByTestId('pb-done')).toHaveCount(0);
});

test('Dues: the customer owes 100, a payment of 40 cash and 60 UPI is split oldest bill first and gets a receipt', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=dues', { waitUntil: 'networkidle' });
  const row = page.getByRole('row').filter({ hasText: customerName });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('100.00');
  await row.getByTestId('pb-due-open').click();
  await expect(page.getByTestId('pb-due-total')).toContainText('100.00');
  await page.getByTestId('pb-take-payment').click();
  const settle = page.getByTestId('pb-settle');
  await settle.getByTestId('pb-settle-CASH').fill('40');
  await settle.getByTestId('pb-settle-UPI').fill('60');
  await expect(settle.getByTestId('pb-settle-total')).toContainText('100.00');
  await expect(settle.getByTestId('pb-settle-preview')).toBeVisible();
  await settle.getByTestId('pb-settle-confirm').click();
  await expect(page.getByTestId('pb-settle-error')).toContainText(
    copy.pharmacy.billing.errors.reasons.REFERENCE_REQUIRED as string,
  );
  await settle.getByTestId('pb-settle-ref-UPI').fill('UPI9035518');
  await settle.getByTestId('pb-settle-confirm').click();
  const link = page.getByTestId('pb-receipt-link');
  await expect(link).toBeVisible();
  const href = (await link.getAttribute('href'))!;
  await page.goto(href);
  await expect(page.getByTestId('pb-receipt-total')).toContainText('100.00');
  await expect(page.getByTestId('pb-receipt-number')).toContainText('PR/');
  await expect(page.getByTestId('pb-receipt-sheet')).toContainText('Lakeview Pharmacy Traders');
  await page.goto('/app/pharmacy?tab=dues', { waitUntil: 'networkidle' });
  await expect(page.getByRole('row').filter({ hasText: customerName })).toHaveCount(0);
});

test('the customer purchases list shows the credit bills', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=customers', { waitUntil: 'networkidle' });
  await page.getByRole('searchbox', { name: cust.search }).fill(customerName);
  await page
    .getByRole('row')
    .filter({ hasText: customerName })
    .getByTestId('pb-customer-open')
    .click();
  await expect(page.getByTestId('pb-purchases')).toContainText(med.name);
});

test('the dues export is an Excel file', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=dues', { waitUntil: 'networkidle' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('pb-dues-export').click(),
  ]);
  expect(download.suggestedFilename()).toBe('pharmacy-dues.xlsx');
});

test('Customers and Dues fit three widths with no sideways scrolling', async () => {
  const page = admin.page;
  for (const tab of ['customers', 'dues']) {
    for (const size of WIDTHS) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto(`/app/pharmacy?tab=${tab}`, { waitUntil: 'networkidle' });
      await expect(
        page.getByTestId(tab === 'customers' ? 'pb-customers' : 'pb-dues'),
      ).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect({ tab, size: size.name, overflow }).toEqual({ tab, size: size.name, overflow: 0 });
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 });
});

test('a person without the right to settle dues has no payment button', async ({ browser }) => {
  const who = await signedIn(browser, 'pharmacist');
  await who.page.goto('/app/pharmacy?tab=dues', { waitUntil: 'networkidle' });
  // the pharmacist may or may not see the tab; if it is there, there is no way to take a payment
  await expect(who.page.getByTestId('pb-take-payment')).toHaveCount(0);
  await who.close();
});
