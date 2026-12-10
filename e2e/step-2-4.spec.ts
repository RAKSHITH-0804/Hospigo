import { expect, test, type Page } from '@playwright/test';
import { closeSessions, copy, sharedSession, waitForPaidVisit } from './helpers';

/**
 * Phase 2.4 items 8 and 9 in a real browser (reception of the demo hospital): the date of birth can be
 * typed as dd-mm-yyyy or dd/mm/yyyy, and the patient's Bills tab lists the bill with a Print link.
 */
test.describe.configure({ mode: 'serial' });
test.afterAll(closeSessions);

const stamp = Date.now();
const date = copy.calendar;
const form = copy.patients.form;

async function fillBasics(page: Page, name: string, seq: number): Promise<void> {
  await page.goto('/app/patients/new');
  await page.getByLabel('Full name *').fill(name);
  await page.getByLabel('Phone *').fill(`9${String(stamp + seq).slice(-9)}`);
}

test('date of birth: typed dd-mm-yyyy and dd/mm/yyyy are accepted; invalid and future dates are refused', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await fillBasics(page, `E2E Typed ${stamp}`, 1);
  // Date of birth is the default way to enter the age
  await expect(page.getByRole('button', { name: form.dobModeDob, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const typed = page.getByPlaceholder(date.typedPlaceholder);
  await expect(typed).toBeVisible();
  // refused: not a real date, and a date in the future
  await typed.fill('31-02-1990');
  await typed.blur();
  await expect(page.getByText(date.typedInvalid)).toBeVisible();
  await typed.fill('01-01-2099');
  await typed.blur();
  await expect(page.getByText(date.typedFuture)).toBeVisible();
  await typed.fill('not a date');
  await typed.blur();
  await expect(page.getByText(date.typedInvalid)).toBeVisible();
  // accepted, both separators
  await typed.fill('15-03-1990');
  await typed.blur();
  await expect(page.getByText(date.typedInvalid)).toHaveCount(0);
  await expect(page.getByText(date.typedFuture)).toHaveCount(0);
  await typed.fill('15/03/1990');
  await typed.blur();
  await expect(page.getByText(date.typedInvalid)).toHaveCount(0);
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.waitForURL(/\/app\/patients\/(?!new)[a-z0-9]+$/, { timeout: 30_000 });
  await expect(page.locator('main')).toContainText(`E2E Typed ${stamp}`);
});

test('the patient Bills tab lists the consultation bill with its type and a Print link', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await fillBasics(page, `E2E Bills ${stamp}`, 2);
  await page.getByPlaceholder(date.typedPlaceholder).fill('01-06-1985');
  await page.getByPlaceholder(date.typedPlaceholder).blur();
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.waitForURL(/\/app\/patients\/(?!new)[a-z0-9]+$/, { timeout: 30_000 });
  const patientUrl = page.url();
  // a visit with cash makes the consultation bill
  await page.getByRole('link', { name: 'New visit' }).click();
  await page.getByRole('radio', { name: /Sunita Deshpande/ }).check();
  await page
    .getByRole('button', { name: /Take cash/ })
    .first()
    .click();
  await waitForPaidVisit(page);
  await page.goto(patientUrl);
  await page.getByText(copy.patients.record.tabBills, { exact: true }).first().click();
  const main = page.locator('main');
  await expect(main).toContainText(/Consultation/);
  const billRow = main.getByRole('row', { name: /Consultation/ }).first();
  await expect(billRow.getByRole('link', { name: /Print/ })).toHaveAttribute('href', /receipt/);
});
