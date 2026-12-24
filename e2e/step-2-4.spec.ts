import { expect, test, type Page } from '@playwright/test';
import { closeSessions, copy, sharedSession, waitForPaidVisit } from './helpers';

/**
 * Phase 2.4 items 8 and 9 in a real browser (reception of the demo hospital): the date of birth can be
 * typed as dd-mm-yyyy or dd/mm/yyyy, and the patient's Bills tab lists the bill with a Print link.
 */
test.describe.configure({ mode: 'serial' });
test.afterAll(closeSessions);

const stamp = Date.now();
const form = copy.patients.form;

async function fillBasics(page: Page, name: string, seq: number): Promise<void> {
  await page.goto('/app/patients/new');
  await page.getByLabel('Full name *').fill(name);
  await page.getByLabel('Phone *').fill(`9${String(stamp + seq).slice(-9)}`);
}

test('date of birth: typed digits become dd-mm-yyyy, dd/mm/yyyy is accepted; invalid and future dates are refused; the age is worked out live', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await fillBasics(page, `E2E Typed ${stamp}`, 1);
  const typed = page.getByPlaceholder(form.dobPlaceholder);
  await expect(typed).toBeVisible();
  // no Age / Date of birth toggle: both boxes are there, and the age is typed only without a date of birth
  await expect(page.getByTestId('patient-age')).toBeEditable();
  const register = page.getByRole('button', { name: 'Register', exact: true });
  // refused: not a real date, and a date in the future (the message comes with Register)
  await typed.fill('31-02-1990');
  await register.click();
  await expect(page.getByText(form.fieldErrorDobInvalid)).toBeVisible();
  await typed.fill('01012099');
  await expect(typed).toHaveValue('01-01-2099');
  await register.click();
  await expect(page.getByText(form.fieldErrorDobFuture)).toBeVisible();
  // accepted: digits are formatted, a pasted dd/mm/yyyy too, and the age appears at once and cannot be typed over
  await typed.fill('15031990');
  await expect(typed).toHaveValue('15-03-1990');
  await expect(page.getByTestId('patient-age')).toHaveValue(/^\d+ y \d+ m \d+ d$/);
  await expect(page.getByTestId('patient-age')).not.toBeEditable();
  await typed.fill('15/03/1990');
  await expect(typed).toHaveValue('15-03-1990');
  await register.click();
  await page.waitForURL(/\/app\/patients\/(?!new)[a-z0-9]+$/, { timeout: 30_000 });
  await expect(page.locator('main')).toContainText(`E2E Typed ${stamp}`);
});

test('the patient Bills tab lists the consultation bill with its type and a Print link', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await fillBasics(page, `E2E Bills ${stamp}`, 2);
  await page.getByPlaceholder(form.dobPlaceholder).fill('01061985');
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
  // printing goes straight to the printer from a button now (no preview link)
  await expect(billRow.getByRole('button', { name: /Print/ })).toBeVisible();
});
