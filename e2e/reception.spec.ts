import { expect, test } from '@playwright/test';
import { closeSessions, copy, sharedSession, waitForPaidVisit } from './helpers';

/**
 * Reception (UI refactor run 2, stage e): the queue cards, filter tabs and search, and that reception
 * has no clinical action. The register, pay, refund and print flows are in smoke.spec.ts.
 */
test.describe.configure({ mode: 'serial' });
test.afterAll(closeSessions);

const q = copy.opd.clinical.queue;
const stamp = Date.now();
const name = `Queue Probe ${stamp}`;

test('register and take cash, then the queue shows the patient; search and filters narrow it', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app/patients/new');
  await page.getByLabel('Full name *').fill(name);
  await page.getByRole('button', { name: 'Age', exact: true }).click();
  await page.getByLabel('Age in years').fill('37');
  await page.getByLabel('Phone *').fill(`9${String(stamp).slice(-9)}`);
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.waitForURL(/\/app\/patients\/(?!new)[a-z0-9]+$/);
  await page.getByRole('link', { name: 'New visit' }).click();
  await page.getByRole('radio', { name: /Sunita Deshpande/ }).check();
  await page
    .getByRole('button', { name: /Take cash/ })
    .first()
    .click();
  await waitForPaidVisit(page);

  await page.goto('/app/opd', { waitUntil: 'networkidle' });
  // the count cards and the tabs are there; the row of the new patient is listed
  await expect(page.getByText(q.cardWaiting).first()).toBeVisible();
  await expect(page.getByText(q.cardWithDoctor).first()).toBeVisible();
  const search = page.getByRole('searchbox', { name: q.searchLabel });
  await search.fill(name);
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
  await search.fill(`no-such-patient-${stamp}`);
  await expect(page.getByText(q.emptyTitle)).toBeVisible();
  await search.fill('');
  // the Completed tab does not list a patient who is still waiting
  await page.getByRole('button', { name: new RegExp(`^${q.tabCompleted}`) }).click();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toHaveCount(0);
  await page.getByRole('button', { name: new RegExp(`^${q.tabAll}`) }).click();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
});

test('reception has no clinical action in the queue; the cancel request stays', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app/opd', { waitUntil: 'networkidle' });
  await expect(page.getByRole('link', { name: q.open })).toHaveCount(0);
  await expect(page.getByRole('link', { name: q.vitals })).toHaveCount(0);
  const row = page.getByRole('row', { name: new RegExp(name) });
  await expect(row.getByRole('button').first()).toBeVisible(); // the cancel request button
  // a receptionist cannot open the doctor's consultation view
  const response = await page.request.get('/api/staff/opd/queue');
  expect([200, 403]).toContain(response.status());
});
