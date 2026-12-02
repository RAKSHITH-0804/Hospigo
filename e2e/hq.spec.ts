import { expect, test, type Page } from '@playwright/test';
import { copy } from './helpers';
import { closeHqSessions, hqSession, readTempPassword, uniq } from './hq-helpers';

/**
 * Phase 2.4: every HQ page and button, as HQ Admin and HQ Staff, on the isolated stack.
 * One new hospital is onboarded at the start and used for everything that changes data, so the
 * demo hospitals of the other specs are never touched.
 */
const hq = copy.admin.hq;
const con = copy.admin.console;

const suffix = uniq();
const hospital = {
  code: `E2E_${suffix}`,
  name: `E2E Hospital ${suffix}`,
  branchCode: 'MAIN',
  branchName: 'Main Branch',
  access: `e2e-${suffix.toLowerCase()}-main`,
  adminName: 'E2E Super Admin',
  adminEmail: `e2e.${suffix.toLowerCase()}@e2e.example.test`,
};
let hospitalId = '';
let tempPassword = '';

test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
  await closeHqSessions();
});

async function goHospital(page: Page, tab?: string): Promise<void> {
  await page.goto(`/admin/hospitals/${hospitalId}`, { waitUntil: 'networkidle' });
  if (tab) {
    await page.getByRole('tab', { name: tab }).click();
  }
}

test('HQ Admin: home lists the hospitals, health and the Onboard button', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await page.goto('/admin', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: hq.homeTitle })).toBeVisible();
  await expect(page.getByRole('row', { name: /Demo North Clinic/ })).toBeVisible();
  await expect(
    page.getByRole('link', { name: copy.admin.console.navOnboard }).first(),
  ).toBeVisible();
  await expect(page.getByText(hq.healthOk).or(page.getByText(hq.healthDegraded))).toBeVisible();
});

test('Onboard: three steps create a hospital, its branch, access code and first Super Admin', async ({
  browser,
}) => {
  const page = await hqSession(browser, 'admin');
  await page.goto('/admin/onboard', { waitUntil: 'networkidle' });
  // step 1: details
  await page.getByLabel(/^Hospital code/).fill(hospital.code);
  await page.getByLabel(con.hospitalName).fill(hospital.name);
  await page.getByLabel(con.branchCode).fill(hospital.branchCode);
  await page.getByLabel(con.branchName).fill(hospital.branchName);
  await page.getByRole('button', { name: hq.next, exact: true }).click();
  // step 2: a refused access code stays on the step and says why
  await page.getByLabel(/^Access code/).fill('abc');
  await page.getByLabel(con.adminName).fill(hospital.adminName);
  await page.getByLabel(con.adminEmail).fill(hospital.adminEmail);
  await page.getByRole('button', { name: hq.next, exact: true }).click();
  await page.getByLabel('Outpatient', { exact: true }).check();
  await page.getByLabel('Laboratory', { exact: true }).check();
  await page.getByRole('button', { name: con.create }).click();
  // too short: nothing is created, the field is named
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: /access code/i })
      .first(),
  ).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(con.doneTitle)).toHaveCount(0);
  await page.getByRole('button', { name: hq.previous }).click();
  await page.getByLabel(/^Access code/).fill(hospital.access);
  await page.getByRole('button', { name: hq.next, exact: true }).click();
  await page.getByLabel('Outpatient', { exact: true }).check();
  await page.getByLabel('Laboratory', { exact: true }).check();
  await page.getByRole('button', { name: con.create }).click();
  await expect(page.getByText(con.doneTitle)).toBeVisible({ timeout: 30_000 });
  tempPassword = await readTempPassword(page);
  expect(tempPassword.length).toBeGreaterThan(8);
  // the page also tells the next command (the starter)
  await expect(page.getByText(/hospital:starter/)).toBeVisible();
  // find the new hospital on the home list and open it
  await page.goto('/admin', { waitUntil: 'networkidle' });
  const row = page.getByRole('row', { name: new RegExp(hospital.code) });
  await expect(row).toBeVisible();
  await row.getByRole('link', { name: hq.open }).click();
  await expect(page).toHaveURL(/\/admin\/hospitals\//);
  hospitalId = page.url().split('/').pop() ?? '';
  expect(hospitalId.length).toBeGreaterThan(5);
});

test('Hospital Overview shows counts only', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await goHospital(page);
  await expect(page.getByText(hospital.name).first()).toBeVisible();
  await expect(page.getByText(hq.countsHint)).toBeVisible();
  await expect(page.getByText(hq.visitsToday).first()).toBeVisible();
});

const second = { code: 'SECOND', name: 'Second Branch' };
const goodAccess = `Mixed-Case_#${suffix}`;

test('Branches: add with the access code rule (refused and accepted values, case-insensitive)', async ({
  browser,
}) => {
  const page = await hqSession(browser, 'admin');
  await goHospital(page, hq.tabBranches);
  await expect(page.getByRole('row', { name: /MAIN/ })).toContainText(hospital.access);
  await page.getByRole('button', { name: con.branchAdd }).click();
  await page.getByLabel(con.branchCode).fill(second.code);
  await page.getByLabel(con.branchName).fill(second.name);
  const add = async (value: string) => {
    await page.getByLabel(/^Access code/).fill(value);
    await page.getByRole('button', { name: con.branchAdd }).click();
  };
  // refused: too short, a space, a quote, an angle bracket, too long
  for (const bad of ['abc12', 'has space1', 'quote"12345', 'angle<123', 'x'.repeat(41)]) {
    await add(bad);
    await expect(page.locator('p[role="alert"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('row', { name: new RegExp(second.code) })).toHaveCount(0);
  }
  // another branch cannot take an existing code, whatever the letter case
  await add(hospital.access.toUpperCase());
  await expect(page.locator('p[role="alert"]')).toContainText(/already used/i, { timeout: 20_000 });
  // accepted: letters, digits and symbols, stored as typed
  await add(goodAccess);
  await expect(page.getByText(con.branchAdded)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('row', { name: new RegExp(second.code) })).toContainText(goodAccess);
});

test('Branches: edit the name, switch off, last active branch is refused', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await goHospital(page, hq.tabBranches);
  const row = page.getByRole('row', { name: new RegExp(second.code) });
  await row.getByRole('button', { name: con.branchEdit }).click();
  await row.getByRole('textbox').first().fill('Second Branch Renamed');
  await row.getByRole('button', { name: con.branchSave }).click();
  await expect(page.getByText(con.branchUpdated)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('row', { name: new RegExp(second.code) })).toContainText(
    'Second Branch Renamed',
  );
  // switch the second one off: it shows Off
  await page
    .getByRole('row', { name: new RegExp(second.code) })
    .getByRole('button', { name: con.branchSwitchOff })
    .click();
  await expect(page.getByRole('row', { name: new RegExp(second.code) })).toContainText(
    con.branchStatusOff,
    { timeout: 20_000 },
  );
  // now MAIN is the last active branch: switching it off is refused and it stays On
  await page
    .getByRole('row', { name: /MAIN/ })
    .getByRole('button', { name: con.branchSwitchOff })
    .click();
  await expect(page.locator('p[role="alert"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('row', { name: /MAIN/ })).toContainText(con.branchStatusOn);
  // switch the second one on again
  await page
    .getByRole('row', { name: new RegExp(second.code) })
    .getByRole('button', { name: con.branchSwitchOn })
    .click();
  await expect(page.getByRole('row', { name: new RegExp(second.code) })).toContainText(
    con.branchStatusOn,
    { timeout: 20_000 },
  );
});
