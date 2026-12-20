import { expect, test } from '@playwright/test';
import { closeSessions, copy, sharedSession, waitForPaidVisit } from './helpers';

/** A prescription print and a patient report print opened for a visit with no completed consultation say so in plain words (with a Back button). */
test.afterAll(closeSessions);

test('prescription and patient report prints of a visit without a completed consultation: plain message and Back', async ({
  browser,
}) => {
  const stamp = Date.now();
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app/patients/new');
  await page.getByLabel('Full name *').fill(`Print Probe ${stamp}`);
  await page.getByTestId('patient-age').fill('40');
  await page.getByLabel('Phone *').fill(`9${String(stamp).slice(-9)}`);
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.waitForURL(/\/app\/patients\/(?!new)[a-z0-9]+$/);
  const patientUrl = page.url();
  await page.getByRole('link', { name: 'New visit' }).click();
  await page.getByRole('radio', { name: /Sunita Deshpande/ }).check();
  await page
    .getByRole('button', { name: /Take cash/ })
    .first()
    .click();
  const visitId = await waitForPaidVisit(page);

  await page.goto(`/print/opd/visits/${visitId}/prescription`);
  const message = copy.print.prescription.notReadyTitle;
  await expect(page.locator('[data-print-error]')).toHaveText(message);
  await expect(page.locator('body')).not.toContainText('Something went wrong');
  const back = page.getByRole('button', { name: copy.back });
  await expect(back).toBeVisible();
  await page.goto(patientUrl);
  await page.goto(`/print/opd/visits/${visitId}/prescription`);
  await page.getByRole('button', { name: copy.back }).click();
  await expect(page).toHaveURL(patientUrl);

  // the patient report says the same, in its own words, with the same Back button
  await page.goto(`/print/opd/visits/${visitId}/report`);
  await expect(page.locator('[data-print-error]')).toHaveText(
    copy.print.patientReport.notReadyTitle,
  );
  await expect(page.locator('body')).not.toContainText('Something went wrong');
  await expect(page.getByRole('button', { name: copy.back })).toBeVisible();
  await page.getByRole('button', { name: copy.back }).click();
  await expect(page).toHaveURL(patientUrl);
});
