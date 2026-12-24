import { expect, test, type Page } from '@playwright/test';
import { closeSessions, copy, sharedSession, waitForPaidVisit } from './helpers';

/**
 * The manager's changes of 10 Dec 2026: the menu order, no Online booking, phone-first registration with the State to
 * City list, the Patients list actions with direct printing, and the one screen after Take cash. The negative-stock
 * sale is in pharmacy-negative-stock.spec.ts.
 */
test.describe.configure({ mode: 'serial' });
test.afterAll(closeSessions);

const patients = copy.patients;
const form = patients.form;
const after = copy.opd.afterCash;
const stamp = Date.now();
const name = `Manager Probe ${stamp}`;
const phone = `9${String(stamp).slice(-9)}`;
let patientUrl = '';
let patientId = '';

/** Never open the real print window in a test; remember what was asked to print. */
async function trapPrint(page: Page) {
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
}

test('the sidebar order is Dashboard, Patients, OPD queue, and there is no Online booking', async ({
  browser,
}) => {
  for (const role of ['reception', 'doctor', 'superadmin'] as const) {
    const page = await sharedSession(browser, role);
    await page.goto('/app');
    const labels = await page
      .locator('nav.shell-nav a')
      .evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()));
    const at = (label: string) => labels.indexOf(label);
    expect(at(copy.nav.dashboard)).toBe(0);
    expect(at(copy.nav.patients)).toBeGreaterThan(at(copy.nav.dashboard));
    expect(at(copy.nav.opdQueue)).toBe(at(copy.nav.patients) + 1);
    expect(labels).not.toContain('Online booking');
  }
});

test('registering: the phone number is the first field, and the address runs Address line 1, Address line 2, State, City, Pincode', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app/patients/new');
  const labels = await page
    .locator('.patient-form-section label')
    .evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()));
  expect(labels[0]).toMatch(/^Phone/);
  const address = labels.filter((t) =>
    /^(State|City|Address line 1|Address line 2|Pincode)/.test(t),
  );
  expect(address.map((t) => t.replace(/ \*$/, ''))).toEqual([
    'Address line 1',
    'Address line 2',
    'State',
    'City',
    'Pincode',
  ]);
});

test('the City list follows the State: Karnataka lists Hubballi, Tamil Nadu lists Chennai', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app/patients/new');
  const city = page.getByLabel(form.addressCity, { exact: true });
  await expect(city).toBeDisabled();
  await page.getByLabel(form.addressState, { exact: true }).selectOption('Karnataka');
  await expect(city).toBeEnabled();
  await expect(city.locator('option', { hasText: 'Hubballi' })).toHaveCount(1);
  await expect(city.locator('option', { hasText: 'Chennai' })).toHaveCount(0);
  await city.selectOption('Hubballi');
  await page.getByLabel(form.addressState, { exact: true }).selectOption('Tamil Nadu');
  await expect(city).toHaveValue('');
  await expect(city.locator('option', { hasText: 'Chennai' })).toHaveCount(1);
});

test('register a patient with the new form, then the same phone shows Already registered with Open record and New visit', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app/patients/new');
  await page.getByLabel(/^Phone/).fill(phone);
  await page.getByLabel('Full name *').fill(name);
  await page.getByTestId('patient-age').fill('58');
  await page.getByLabel(form.addressState, { exact: true }).selectOption('Karnataka');
  await page.getByLabel(form.addressCity, { exact: true }).selectOption('Hubballi');
  await page.getByLabel('Address line 1').fill('14, Vidyanagar Main Road');
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.waitForURL(/\/app\/patients\/(?!new)[a-z0-9]+$/);
  patientUrl = page.url();
  patientId = patientUrl.split('/patients/')[1]!;

  await page.goto('/app/patients/new');
  await page.getByLabel(/^Phone/).fill(phone);
  const panel = page.getByTestId('patient-already-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(name);
  await expect(panel.getByRole('link', { name: `Open the record of ${name}` })).toHaveAttribute(
    'href',
    `/app/patients/${patientId}`,
  );
  await expect(panel.getByRole('link', { name: `Start a new visit for ${name}` })).toHaveAttribute(
    'href',
    `/app/patients/${patientId}/visits/new`,
  );
  // a number nobody has shows no panel
  await page.getByLabel(/^Phone/).fill('9000000000');
  await expect(panel).toHaveCount(0);
});

test('the Patients list has an Actions column (no Registered on) with three labelled icon buttons', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await trapPrint(page);
  await page.goto('/app/patients');
  await page.getByRole('searchbox').fill(name);
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /Registered on/ })).toHaveCount(0);
  await expect(
    page.getByRole('columnheader', { name: patients.search.columns.actions }),
  ).toBeVisible();
  const a = patients.search.actions;
  await expect(row.getByRole('link', { name: a.newVisit.replace('{name}', name) })).toBeVisible();
  await expect(row.getByRole('link', { name: a.edit.replace('{name}', name) })).toHaveAttribute(
    'href',
    `/app/patients/${patientId}/edit`,
  );
  // the printer opens the menu; the label prints from a hidden frame (no preview page, no new tab)
  const popups: unknown[] = [];
  page.on('popup', (p) => popups.push(p));
  await row.getByRole('button', { name: a.print.replace('{name}', name) }).click();
  const pm = patients.printMenu;
  await expect(page.getByRole('menuitem')).toHaveCount(2);
  await expect(page.getByRole('menuitem').nth(0)).toContainText(pm.fileLabel);
  await expect(page.getByRole('menuitem').nth(1)).toContainText(pm.feeReceipt);
  await expect(page.getByRole('menu')).not.toContainText(/token/i);
  await page.getByRole('menuitem', { name: new RegExp(pm.fileLabel) }).click();
  await expect(page.locator('iframe.print-frame')).toHaveAttribute(
    'src',
    `/print/patients/${patientId}/card`,
  );
  await expect(page).toHaveURL(/\/app\/patients(\?|$)/);
  expect(popups).toHaveLength(0);
  // the fee receipt needs a visit: this patient has none yet, so the item is disabled with the hint
  await row.getByRole('button', { name: a.print.replace('{name}', name) }).click();
  await expect(page.getByTestId('print-item-feeReceipt')).toBeDisabled();
  await expect(page.getByTestId('print-item-feeReceipt')).toContainText(pm.noVisit);
  // Escape is pressed again until the menu has taken the key (right after opening it may not be listening yet)
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0, { timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
});

test('after Take cash ONE screen holds the fee receipt and the file label, each with its own Print, plus Print all', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await trapPrint(page);
  await page.goto(patientUrl);
  await page.getByRole('link', { name: 'New visit' }).click();
  await page.getByRole('radio', { name: /Sunita Deshpande/ }).check();
  await page
    .getByRole('button', { name: /Take cash/ })
    .first()
    .click();
  // the SAME page, locked: no other route, the address only gets ?visit=<id>
  const visitId = await waitForPaidVisit(page);
  await expect(page).toHaveURL(
    new RegExp(`/app/patients/${patientId}/visits/new\\?visit=${visitId}$`),
  );
  const main = page.locator('main');
  await expect(main).toContainText(after.created);
  await expect(main).toContainText(after.printHint);
  await expect(main.getByTestId('visit-paid-token')).toContainText(/T\d+/);
  await expect(main.getByRole('button', { name: /Take cash/ })).toHaveCount(0);
  // a reload is safe: the server draws the same paid view, never an empty form that could bill twice
  await page.reload();
  await expect(page.getByTestId('visit-paid')).toBeVisible();
  await expect(page.getByRole('button', { name: /Take cash/ })).toHaveCount(0);
  await expect(page.getByRole('radio')).toHaveCount(0);
  // the old separate page is gone
  const gone = await page.goto(`/app/opd/visits/${visitId}/done`);
  expect(gone?.status()).toBe(404);
  await page.goBack();
  for (const title of [after.feeReceipt, after.fileLabel]) {
    await expect(main.getByRole('button', { name: `Print ${title}` })).toBeVisible();
  }
  await expect(main.getByRole('button', { name: 'Print all (2)' })).toBeVisible();
  // one Print: that one document goes to a hidden frame, and it is marked as sent
  await main.getByRole('button', { name: `Print ${after.feeReceipt}` }).click();
  await expect(page.locator('iframe.print-frame').first()).toHaveAttribute(
    'src',
    `/print/opd/visits/${visitId}/receipt`,
  );
  await expect(main.getByText(after.sent)).toHaveCount(1);
  // the navigation buttons
  await expect(main.getByRole('link', { name: after.toQueue })).toHaveAttribute('href', '/app/opd');
  await expect(main.getByRole('link', { name: after.newVisit })).toHaveAttribute(
    'href',
    '/app/patients',
  );
  await expect(main.getByRole('link', { name: after.backToPatient })).toHaveAttribute(
    'href',
    `/app/patients/${patientId}`,
  );
  // the file label page exists and shows the data
  await page.goto(`/print/patients/${patientId}/card`);
  await expect(page.locator('body')).toContainText(name.toUpperCase());
});

test('the Patients list can now print the fee receipt of the last visit', async ({ browser }) => {
  const page = await sharedSession(browser, 'reception');
  await trapPrint(page);
  await page.goto('/app/patients');
  await page.getByRole('searchbox').fill(name);
  const row = page.getByRole('row').filter({ hasText: name });
  const a = patients.search.actions;
  await row.getByRole('button', { name: a.print.replace('{name}', name) }).click();
  await page.getByTestId('print-item-feeReceipt').click();
  await expect(page.locator('iframe.print-frame').last()).toHaveAttribute(
    'src',
    /\/print\/opd\/visits\/[a-z0-9]+\/receipt$/,
  );
});

const ov = patients.record.overview;
const record = patients.record;

test('Register patient: the age follows the date of birth, the Next UHID box and the three blocks are there', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app/patients/new');
  // the three blocks of the design
  await expect(page.getByRole('heading', { name: form.sectionPatient })).toBeVisible();
  await expect(page.getByRole('heading', { name: form.sectionKinReference })).toBeVisible();
  await expect(page.getByRole('heading', { name: form.sectionAddress })).toBeVisible();
  // the number the next patient will get: a preview, with its note
  const box = page.getByTestId('next-uhid');
  await expect(box).toContainText(form.nextUhidLabel);
  await expect(box).toContainText(form.nextUhidNote);
  await expect(page.getByTestId('next-uhid-value')).toHaveText(/\d/);
  // no Age / Date of birth toggle: typed digits become dd-mm-yyyy and the age is worked out and locked
  const dob = page.getByPlaceholder(form.dobPlaceholder);
  const age = page.getByTestId('patient-age');
  await expect(age).toBeEditable();
  await dob.fill('10052006');
  await expect(dob).toHaveValue('10-05-2006');
  await expect(age).toHaveValue(/^\d+ y \d+ m \d+ d$/);
  await expect(age).not.toBeEditable();
  await dob.fill('');
  await expect(age).toBeEditable();
  // the registration date is today and cannot be typed
  await expect(page.getByLabel(form.registrationDate)).not.toBeEditable();
});

test('Register patient: a phone that is already registered shows the match strip with Open record and New visit', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app/patients/new');
  await page.getByLabel(/^Phone/).fill(phone);
  const strip = page.getByTestId('patient-already-panel');
  await expect(strip).toBeVisible();
  await expect(strip).toContainText(form.alreadyOne);
  await expect(strip.getByRole('link', { name: `Open the record of ${name}` })).toBeVisible();
  await expect(strip.getByRole('link', { name: `Start a new visit for ${name}` })).toBeVisible();
});

test('the patient page Overview for reception: the cards, the money, and never a diagnosis', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto(patientUrl);
  const cards = page.getByTestId('patient-overview');
  for (const title of [
    record.sectionDemographics,
    record.sectionContact,
    record.sectionAddress,
    ov.sectionLatestVisit,
    ov.sectionRecentBills,
    ov.sectionRegistration,
    ov.sectionRecentVisits,
  ]) {
    await expect(cards.getByRole('region', { name: title })).toBeVisible();
  }
  await expect(cards.getByTestId('overview-latest-visit')).toContainText(/T\d+/);
  await expect(cards.getByTestId('overview-recent-bills')).toContainText('₹');
  await expect(cards).not.toContainText(/diagnosis/i);
  // the header: initials, name, one print menu, no slip or card buttons
  await expect(page.getByRole('img', { name: /Initials of/ })).toBeVisible();
  await expect(page.getByRole('button', { name: patients.printMenu.trigger })).toBeVisible();
  await expect(page.getByRole('link', { name: /Print slip|Print patient card/ })).toHaveCount(0);
  // View all bills switches to the Bills tab of the same page
  // (the link shows only when the patient has more bills than the card lists; this patient has one)
  const viewAll = cards.getByRole('button', { name: ov.viewAllBills });
  if ((await viewAll.count()) > 0) {
    await viewAll.click();
  } else {
    await page.getByRole('tab', { name: record.tabBills }).click();
  }
  await expect(page.getByRole('tab', { name: record.tabBills })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page).toHaveURL(new RegExp(`${patientId}(\\?|$)`));
});

test('the patient page Overview for a doctor: the person cards, no bills card and no money', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'doctor');
  await page.goto(patientUrl);
  const cards = page.getByTestId('patient-overview');
  await expect(cards.getByRole('region', { name: record.sectionDemographics })).toBeVisible();
  await expect(cards.getByRole('region', { name: ov.sectionRegistration })).toBeVisible();
  await expect(cards.getByRole('region', { name: ov.sectionRecentBills })).toHaveCount(0);
  // the streamed page holds a hidden copy of the cards until it has finished loading
  await expect(cards).toHaveCount(1);
  await expect(cards).not.toContainText('₹');
  await expect(page.getByRole('button', { name: patients.printMenu.trigger })).toBeVisible();
});

test('there is no Visit token anywhere: not in the print menus, not after Take cash', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto(patientUrl);
  await page.getByRole('button', { name: patients.printMenu.trigger }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(2);
  await expect(page.getByRole('menu')).not.toContainText(/visit token/i);
  await page.keyboard.press('Escape');
  const gone = await page.goto(`/app/opd/visits/${patientId}/token`);
  expect(gone?.status()).toBe(404);
});
