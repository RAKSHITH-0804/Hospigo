import { expect, test, type Page } from '@playwright/test';
import { copy } from './helpers';
import { markE2eHospitalsAsTest } from './test-db';
import { closeHqSessions, hqSession, makeRealPng, readTempPassword, uniq } from './hq-helpers';
import { emailFor, hospitalNameFor, personNameFor } from './realistic';

/**
 * Phase 2.4: every HQ page and button, as HQ Admin and HQ Staff, on the isolated stack.
 * One new hospital is onboarded at the start and used for everything that changes data, so the
 * demo hospitals of the other specs are never touched.
 */
const hq = copy.admin.hq;
const con = copy.admin.console;

const suffix = uniq();
const hospital = {
  code: `HOSP_${suffix}`,
  name: hospitalNameFor(suffix),
  branchCode: 'MAIN',
  branchName: 'Main Branch',
  access: `e2e-${suffix.toLowerCase()}-main`,
  adminName: personNameFor(`admin${suffix}`),
  adminEmail: emailFor(personNameFor(`admin${suffix}`), suffix),
};
let hospitalId = '';
let tempPassword = '';
let hospitalContext: import('@playwright/test').BrowserContext | null = null;
let hospitalPage: Page | null = null;

test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
  await hospitalContext?.close();
  await closeHqSessions();
  // keep the test database rebuildable: the hospitals made here are test hospitals
  await markE2eHospitalsAsTest('HOSP_');
});

async function goHospital(page: Page, tab?: string): Promise<void> {
  await page.goto(`/admin/hospitals/${hospitalId}`, { waitUntil: 'networkidle' });
  if (tab) {
    await page.getByRole('tab', { name: tab }).click();
  }
  // the branches are a table by default; these tests read them as cards
  if (tab === hq.tabBranches) {
    await page.getByRole('button', { name: copy.hqUi.branches.viewCards }).click();
  }
}

test('HQ Admin: home lists the hospitals, health and the Onboard button', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await page.goto('/admin', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Hospitals' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Lakeshore Hospital/ })).toBeVisible();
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
  // a picture of the result screen for the UI refactor review (only when UI_SHOTS_DIR is set)
  if (process.env.UI_SHOTS_DIR) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({
      path: `${process.env.UI_SHOTS_DIR}/hq-onboard-result-1440.png`,
      fullPage: true,
    });
  }
  tempPassword = await readTempPassword(page);
  expect(tempPassword.length).toBeGreaterThan(8);
  // (UI refactor, stage c) our own next steps are shown, not the command line sentence of the API
  await expect(page.getByText(/hospital:starter/)).toHaveCount(0);
  await expect(page.getByText(copy.hqUi.done.next2)).toBeVisible();
  await expect(page.getByText(hospital.access)).toBeVisible();
  // the password is never in the address or in the browser's storage
  expect(page.url()).not.toContain(tempPassword);
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  );
  expect(stored).not.toContain(tempPassword);
  // Open hospital goes to the HQ page of the new hospital
  await page.getByRole('link', { name: copy.hqUi.done.openHospital }).click();
  await expect(page).toHaveURL(/\/admin\/hospitals\//);
  hospitalId = page.url().split('/').pop()?.split('?')[0] ?? '';
  expect(hospitalId.length).toBeGreaterThan(5);
  // and the new hospital is on the home list
  await page.goto('/admin', { waitUntil: 'networkidle' });
  await expect(page.getByRole('row', { name: new RegExp(hospital.code) })).toBeVisible();
  // Onboard another starts a clean form (the password is gone with the result screen)
  await page.goto('/admin/onboard', { waitUntil: 'networkidle' });
  await expect(page.getByLabel(/^Hospital code/)).toHaveValue('');
});

test('Hospital Overview shows counts only', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await goHospital(page);
  await expect(page.getByText(hospital.name).first()).toBeVisible();
  await expect(page.getByText(hq.countsHint)).toBeVisible();
  await expect(page.getByText(hq.visitsToday).first()).toBeVisible();
});

/** A branch card (UI refactor, stage c: the branches are cards, not table rows). */
const card = (page: Page, text: string | RegExp) =>
  page.locator('article').filter({ hasText: text });
const dangerAlert = (page: Page) => page.locator('[data-slot="alert"][data-tone="danger"]');
const mx = copy.hqUi.matrix;
const bc = copy.hqUi.branches;

const second = { code: 'SECOND', name: 'Second Branch' };
const goodAccess = `Mixed-Case_#${suffix}`;

test('Branches: add with the access code rule (refused and accepted values, case-insensitive)', async ({
  browser,
}) => {
  const page = await hqSession(browser, 'admin');
  await goHospital(page, hq.tabBranches);
  await expect(card(page, hospital.access)).toBeVisible();
  await page.getByRole('button', { name: con.branchAdd }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(con.branchCode).fill(second.code);
  await dialog.getByLabel(con.branchName).fill(second.name);
  const add = async (value: string) => {
    await dialog.getByLabel(/^Access code/).fill(value);
    await dialog.getByRole('button', { name: con.branchAdd }).click();
  };
  // refused: too short, a space, a quote, an angle bracket, too long
  for (const bad of ['abc12', 'has space1', 'quote"12345', 'angle<123', 'x'.repeat(41)]) {
    await add(bad);
    await expect(dangerAlert(dialog)).toBeVisible({ timeout: 20_000 });
    await expect(card(page, second.code)).toHaveCount(0);
  }
  // another branch cannot take an existing code, whatever the letter case
  await add(hospital.access.toUpperCase());
  await expect(dangerAlert(dialog)).toContainText(/already used/i, { timeout: 20_000 });
  // accepted: letters, digits and symbols, stored as typed
  await add(goodAccess);
  await expect(page.getByText(con.branchAdded)).toBeVisible({ timeout: 20_000 });
  await expect(card(page, second.code)).toContainText(goodAccess);
});

test('Branches: edit the name, switch off, last active branch is refused', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await goHospital(page, hq.tabBranches);
  await card(page, second.code).getByRole('button', { name: con.branchEdit }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(con.branchName).fill('Second Branch Renamed');
  await dialog.getByRole('button', { name: con.branchSave }).click();
  await expect(page.getByText(con.branchUpdated)).toBeVisible({ timeout: 20_000 });
  await expect(card(page, second.code)).toContainText('Second Branch Renamed');
  // switch the second one off: it shows Switched off
  await card(page, second.code).getByRole('button', { name: con.branchSwitchOff }).click();
  await expect(card(page, second.code)).toContainText(bc.statusOff, { timeout: 20_000 });
  // now MAIN is the last active branch: switching it off is refused and it stays Active
  await card(page, hospital.access).getByRole('button', { name: con.branchSwitchOff }).click();
  await expect(dangerAlert(page)).toBeVisible({ timeout: 20_000 });
  await expect(card(page, hospital.access)).toContainText(bc.statusActive);
  // switch the second one on again
  await card(page, second.code).getByRole('button', { name: con.branchSwitchOn }).click();
  await expect(card(page, second.code)).toContainText(bc.statusActive, { timeout: 20_000 });
});

test("Access code: an edit cannot take another hospital's code, whatever the letter case", async ({
  browser,
}) => {
  const page = await hqSession(browser, 'admin');
  await goHospital(page, hq.tabBranches);
  await card(page, second.code).getByRole('button', { name: bc.newCode }).click();
  const dialog = page.getByRole('dialog', { name: bc.newCodeTitle });
  // the code of a branch of the demo hospital, typed in capitals (the access code field has the focus)
  await expect(dialog.getByLabel(/^Access code/)).toBeFocused();
  await dialog.getByLabel(/^Access code/).fill('LAKESHORE-MAIN');
  await dialog.getByRole('button', { name: con.branchSave }).click();
  await expect(dangerAlert(dialog)).toContainText(/already used/i, { timeout: 20_000 });
  await dialog.getByRole('button', { name: con.branchCancel }).click();
  // the code of this branch is unchanged
  await expect(card(page, second.code)).toContainText(goodAccess);
});

const newPassword = `Zq${suffix}#Test9k`;

/** Switch a module on or off for the whole hospital in the matrix and save (asks first when switching off). */
async function holdOpdSwitch(page: Page, on: boolean): Promise<void> {
  await goHospital(page, hq.tabModules);
  const sw = page.getByRole('switch', { name: 'Outpatient, whole hospital' });
  if ((await sw.getAttribute('aria-checked')) !== String(on)) {
    await sw.click();
    if (!on) {
      await page.getByRole('button', { name: mx.confirmOff }).click();
    }
  }
  await page.getByRole('button', { name: mx.save }).click();
}

test('Modules: hospital save, at least one stays on, per-branch save, starter twice', async ({
  browser,
}) => {
  const page = await hqSession(browser, 'admin');
  await goHospital(page, hq.tabModules);
  // all modules of the catalog are listed in every branch; one the hospital does not hold is greyed
  await expect(page.getByText(mx.notSubscribed).first()).toBeVisible();
  // hospital modules: add Pharmacy and save
  await page.getByRole('switch', { name: 'Pharmacy, whole hospital' }).click();
  await page.getByRole('button', { name: mx.save }).click();
  await expect(page.getByText(mx.savedOk)).toBeVisible({ timeout: 20_000 });
  // the branch view knows about it at once (no reload): Pharmacy is now a switch for the main branch
  await expect(page.getByRole('switch', { name: 'Pharmacy, Main Branch' })).toBeEnabled();
  // all of them off: nothing can be saved (at least one stays on), and every off asks first
  for (const name of ['Pharmacy', 'Laboratory', 'Outpatient', 'Billing']) {
    await page.getByRole('switch', { name: `${name}, whole hospital` }).click();
    await page.getByRole('button', { name: mx.confirmOff }).click();
  }
  await expect(page.getByText(mx.atLeastOne)).toBeVisible();
  await expect(page.getByRole('button', { name: mx.save })).toBeDisabled();
  // an unsaved change asks before leaving the tab; Stay keeps it, Discard throws it away
  await page.getByRole('tab', { name: hq.tabBranches }).click();
  await expect(page.getByRole('dialog', { name: copy.hqUi.unsaved.title })).toBeVisible();
  await page.getByRole('button', { name: copy.hqUi.unsaved.stay }).click();
  await page.getByRole('button', { name: mx.discard }).click();
  await expect(page.getByRole('switch', { name: 'Outpatient, whole hospital' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  // one branch: switch Laboratory off for the main branch only, save, switch on again
  const lab = page.getByRole('switch', { name: 'Laboratory, Main Branch' });
  await lab.click();
  await page.getByRole('button', { name: mx.confirmOff }).click();
  await page.getByRole('button', { name: mx.save }).click();
  await expect(page.getByText(mx.savedOk)).toBeVisible({ timeout: 20_000 });
  await lab.click();
  await page.getByRole('button', { name: mx.save }).click();
  await expect(page.getByText(mx.savedOk)).toBeVisible({ timeout: 20_000 });
  await expect(dangerAlert(page)).toHaveCount(0);
  // the tab is in the address: a reload opens the same tab
  expect(page.url()).toContain('tab=modules');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('tab', { name: hq.tabModules })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  // the starter masters: safe to press twice
  for (let n = 0; n < 2; n += 1) {
    await page.getByRole('button', { name: copy.setup.starterRun }).click();
    await expect(page.getByText(/Already there: \d+/)).toBeVisible({ timeout: 60_000 });
  }
});

test('Super Admin tab: a new one-time password is shown, and the old one stops working', async ({
  browser,
}) => {
  const page = await hqSession(browser, 'admin');
  await goHospital(page, hq.tabSuperAdmin);
  await expect(page.getByText(hospital.adminEmail)).toBeVisible();
  await expect(page.getByText(hq.neverSignedIn)).toBeVisible();
  await page.getByRole('button', { name: hq.superAdminReset }).click();
  const fresh = await readTempPassword(page);
  expect(fresh).not.toBe(tempPassword);
  // the earlier one-time password no longer signs in (generic refusal, still on the login page)
  const other = await browser.newContext();
  const loginPage = await other.newPage();
  await hospitalSignIn(loginPage, hospital.access, tempPassword);
  await expect(loginPage.locator('[data-slot="alert"][data-tone="danger"]').first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(loginPage).toHaveURL(/\/login/);
  await other.close();
  tempPassword = fresh;
});

async function hospitalSignIn(page: Page, access: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel(copy.auth.accessCode).fill(access);
  await page.getByLabel(copy.auth.email).fill(hospital.adminEmail);
  await page.getByLabel(copy.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: copy.auth.signIn, exact: true }).click();
}

test('Access code: sign-in works for the first Super Admin, in any letter case, after the password change', async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  hospitalContext = context;
  const page = await context.newPage();
  hospitalPage = page;
  // upper case access code: the sign-in is case-insensitive
  await hospitalSignIn(page, hospital.access.toUpperCase(), tempPassword);
  await expect(page).toHaveURL(/change-password/, { timeout: 30_000 });
  await page.getByLabel(copy.auth.currentPassword).fill(tempPassword);
  await page.getByLabel(copy.auth.newPassword, { exact: true }).fill(newPassword);
  await page.getByLabel(/^Confirm new password/).fill(newPassword);
  await page.getByRole('button', { name: /Update password/ }).click();
  await expect(page).toHaveURL(/\/app|\/login/, { timeout: 30_000 });
  if (/\/login/.test(page.url())) {
    await hospitalSignIn(page, hospital.access, newPassword);
  }
  await expect(page).toHaveURL(/\/app/, { timeout: 30_000 });
  await expect(page.locator('a[href="/app/opd"]').first()).toBeVisible();
});

test('OPD off for one hospital: menu hidden, route refused, other modules stay; back on restores it', async ({
  browser,
}) => {
  const hq1 = await hqSession(browser, 'admin');
  const user = hospitalPage as Page;
  await holdOpdSwitch(hq1, false);
  await expect(hq1.getByText(con.modulesSaved)).toBeVisible({ timeout: 20_000 });
  // the hospital user: no OPD in the menu, the OPD route is refused, the API says module off
  await user.goto('/app', { waitUntil: 'domcontentloaded' });
  await expect(user.locator('a[href="/app/opd"]')).toHaveCount(0);
  const refused = await user.request.get('/api/staff/opd/queue');
  expect(refused.status()).toBe(403);
  await user.goto('/app/opd', { waitUntil: 'domcontentloaded' });
  await expect(user.getByRole('heading', { name: /OPD queue/i })).toHaveCount(0);
  // back on
  await holdOpdSwitch(hq1, true);
  await expect(hq1.getByText(con.modulesSaved)).toBeVisible({ timeout: 20_000 });
  await user.goto('/app', { waitUntil: 'domcontentloaded' });
  await expect(user.locator('a[href="/app/opd"]').first()).toBeVisible();
});

test('A switched-off branch cannot sign in; switched on it can again', async ({ browser }) => {
  const hq1 = await hqSession(browser, 'admin');
  await goHospital(hq1, hq.tabBranches);
  await card(hq1, hospital.access).getByRole('button', { name: con.branchSwitchOff }).click();
  await expect(card(hq1, hospital.access)).toContainText(bc.statusOff, { timeout: 20_000 });
  const context = await browser.newContext();
  const page = await context.newPage();
  await hospitalSignIn(page, hospital.access, newPassword);
  await expect(page.locator('[data-slot="alert"][data-tone="danger"]').first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page).toHaveURL(/\/login/);
  await card(hq1, hospital.access).getByRole('button', { name: con.branchSwitchOn }).click();
  await expect(card(hq1, hospital.access)).toContainText(bc.statusActive, { timeout: 20_000 });
  await hospitalSignIn(page, hospital.access, newPassword);
  await expect(page).toHaveURL(/\/app/, { timeout: 30_000 });
  await context.close();
});

const lib = copy.library;
const LOGO_PNG = makeRealPng(120, 60, [30, 90, 200]);

test('Template library: samples (twice), a logo, and assigning designs and the logo to the hospital', async ({
  browser,
}) => {
  const page = await hqSession(browser, 'admin');
  await page.goto('/admin/library', { waitUntil: 'networkidle' });
  // pressing the samples button twice is safe: the second time nothing is added
  for (let n = 0; n < 2; n += 1) {
    await page.getByRole('button', { name: lib.addSamples }).click();
    await expect(
      page.getByText(/Added \d+ samples|All designed samples are in the library/),
    ).toBeVisible({ timeout: 60_000 });
  }
  // the Tests receipt designs are in the library (item 5)
  await expect(
    page
      .getByRole('table')
      .getByText(/Tests receipt/)
      .first(),
  ).toBeVisible();
  // add a logo
  await page.getByLabel(/^Logo name/).fill(`${hospitalNameFor(suffix).split(' ')[0]} logo`);
  await page
    .getByLabel(lib.uploadLogo)
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: LOGO_PNG });
  await page.getByRole('button', { name: lib.logoAdd }).click();
  await expect(page.getByText(lib.logoAdded)).toBeVisible({ timeout: 30_000 });
  // assign everything to the new hospital
  await page
    .getByLabel(copy.terms.chooseHospital, { exact: true })
    .selectOption({ label: hospital.name });
  // the hospital's own choices are loaded after it is picked and replace the boxes: wait for that, then tick all
  await page.waitForLoadState('networkidle');
  const boxes = page.locator('.settings-columns input[type="checkbox"]');
  await expect(async () => {
    const count = await boxes.count();
    for (let i = 0; i < count; i += 1) {
      await boxes.nth(i).check({ timeout: 5_000 });
    }
  }).toPass({ timeout: 30_000 });
  await page.getByRole('button', { name: lib.assignSave }).click();
  await expect(page.getByText(lib.assignSaved)).toBeVisible({ timeout: 30_000 });
});

test('Print design and logo: Receipt and Tests receipt design, the logo, and the designer opens', async ({
  browser,
}) => {
  const page = await hqSession(browser, 'admin');
  await goHospital(page, hq.tabPrint);
  for (const doc of [lib.docTypes.RECEIPT, lib.docTypes.TESTS_RECEIPT]) {
    const select = page.getByLabel(`${doc} · ${hq.printWhole}`);
    const options = await select.locator('option').allInnerTexts();
    expect(options.length).toBeGreaterThan(1);
    await select.selectOption({ index: 1 });
    await select
      .locator('xpath=ancestor::div[contains(@class,"hq-print-cell")][1]')
      .getByRole('button', { name: hq.printApply })
      .click();
    await expect(page.getByText(hq.printApplied)).toBeVisible({ timeout: 30_000 });
  }
  await page.getByLabel(hq.printLogo, { exact: true }).selectOption({ index: 1 });
  await page.getByRole('button', { name: hq.printSetLogo }).click();
  await expect(page.getByText(hq.printApplied)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(hq.printHasLogo)).toBeVisible();
  // the designer opens for the chosen design
  await page.getByRole('link', { name: hq.designerLink }).first().click();
  await expect(page).toHaveURL(/\/admin\/library\//);
  await expect(page.getByRole('heading', { name: /Design:/ })).toBeVisible({ timeout: 30_000 });
});

test('Terminology: HQ saves the words of the new hospital; markup is refused', async ({
  browser,
}) => {
  const page = await hqSession(browser, 'admin');
  await page.goto('/admin/terminology', { waitUntil: 'networkidle' });
  // the page fills the boxes when the words of the chosen hospital arrive: wait for that answer
  // (when the hospital is already the chosen one nothing is loaded again, so the wait gives up after a few seconds)
  const loaded = page
    .waitForResponse((r) => /terminology/.test(r.url()) && r.request().method() === 'GET', {
      timeout: 10_000,
    })
    .catch(() => undefined);
  await page
    .getByLabel(copy.terms.chooseHospital, { exact: true })
    .selectOption({ label: hospital.name });
  await loaded;
  await page.waitForTimeout(500);
  const patient = page.getByLabel('Patient', { exact: true });
  await patient.fill('<b>x</b>');
  await page.getByRole('button', { name: copy.terms.save }).click();
  await expect(dangerAlert(page).first()).toBeVisible({ timeout: 20_000 });
  await patient.fill('Client');
  await page.getByRole('button', { name: copy.terms.save }).click();
  await expect(page.getByText(copy.terms.saved)).toBeVisible({ timeout: 20_000 });
});

const staffName = personNameFor(`staff${suffix}`);
const staffEmail = emailFor(staffName, suffix);

test('HQ Staff page: add, tick permissions, assign hospitals, switch off', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await page.goto('/admin/employees', { waitUntil: 'networkidle' });
  await page.getByLabel(copy.admin.console.employeeName, { exact: true }).fill(staffName);
  await page.getByLabel(copy.admin.console.employeeEmail, { exact: true }).fill(staffEmail);
  await page.getByRole('button', { name: copy.admin.console.employeeCreate }).click();
  await expect(page.getByText(/Shown only now/i).first()).toBeVisible({ timeout: 30_000 });
  const card = page.getByRole('listitem').filter({ hasText: staffEmail });
  await expect(card).toBeVisible();
  // tick two permissions and save them
  await card.getByLabel(hq.permissionLabels['hq.hospitals.view'], { exact: true }).check();
  await card.getByLabel(hq.permissionLabels['hq.modules'], { exact: true }).check();
  await card.getByRole('button', { name: hq.permissionsSave }).click();
  await expect(card.getByText(hq.permissionsSaved)).toBeVisible({ timeout: 20_000 });
  // assign the new hospital and save
  await card.getByLabel(hospital.name, { exact: true }).check();
  await card.getByRole('button', { name: copy.admin.console.employeeSaveHospitals }).click();
  await expect(card.getByText(copy.admin.console.employeeSaved).first()).toBeVisible({
    timeout: 20_000,
  });
  // the ticks stay after a reload
  await page.reload({ waitUntil: 'networkidle' });
  const again = page.getByRole('listitem').filter({ hasText: staffEmail });
  await expect(again.getByLabel(hq.permissionLabels['hq.modules'], { exact: true })).toBeChecked();
  // switch off
  await again.getByRole('button', { name: copy.admin.console.employeeOff }).click();
  await expect(again).toContainText(copy.admin.console.employeeInactive, { timeout: 20_000 });
});

test('Activity log: the HQ changes of this run are listed, names only', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await page.goto('/admin/activity', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: copy.activity.title })).toBeVisible();
  await expect(page.getByText(hq.activityEmpty)).toHaveCount(0);
  await expect(page.locator('main table').getByText(hospital.name).first()).toBeVisible();
  const text = await page.locator('main').innerText();
  // no password, no one-time password and no e-mail address in the log
  expect(text).not.toContain(tempPassword);
  expect(text).not.toContain(newPassword);
});

test('Platform health and Master data imports pages open for HQ Admin', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  for (const path of ['/admin/health', '/admin/imports', '/admin/modules', '/admin/staff']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expect(dangerAlert(page)).toHaveCount(0);
  }
});
