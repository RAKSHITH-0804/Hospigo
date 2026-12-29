import { expect, test, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { copy, signedIn } from './helpers';
import { medicineNameFor, runTail } from './realistic';
import { menuLink, openFromMenu } from './pharmacy-menu';

/**
 * Pharmacy P1-1: the Medicines tab. A PharmacyAdmin adds, edits, switches off and filters medicines and
 * switches a branch; a Pharmacist may only read and download; the page fits phone, tablet and wide
 * screens. Every medicine is made with a code of its own, so runs never collide.
 */
const m = copy.pharmacy.medicines;
const suffix = runTail();
let n = 0;
const code = (p: string) => `${p}${suffix}${(n += 1)}`;

test.describe.configure({ mode: 'serial' });

// One sign-in per person for the whole file (the sign-in is rate limited per minute, and every test here
// needs a signed-in page).
let admin: Awaited<ReturnType<typeof signedIn>>;
let pharmacist: Awaited<ReturnType<typeof signedIn>>;
test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  pharmacist = await signedIn(browser, 'pharmacist');
});
test.afterAll(async () => {
  await admin.close();
  await pharmacist.close();
});

const packText = (pack: string, units: number, packsPerBox: number) =>
  `${m.packLine.replace('{pack}', pack).replace('{n}', String(units))} · ${m.boxLine.replace('{n}', String(packsPerBox))} · ${m.soldLoose}`;

const rowOf = (page: Page, name: string) =>
  // a medicine with no GST yet is also listed in the Missing GST panel (rows with a Select box): only the list rows count
  page
    .getByRole('row')
    .filter({ has: page.getByText(name, { exact: true }) })
    .filter({ hasNot: page.getByRole('checkbox') });

async function search(page: Page, text: string) {
  await page.getByRole('searchbox', { name: m.searchLabel }).fill(text);
}

test('a PharmacyAdmin adds a medicine, edits it, switches it off and finds it by filter', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy');
  await openFromMenu(page, copy.pharmacy.nav.items.medicines!);
  await expect(page).toHaveURL(/tab=medicines/);
  await expect(menuLink(page, copy.pharmacy.nav.items.medicines)).toBeVisible();
  await expect(page.getByRole('button', { name: m.add })).toBeVisible();

  // Add
  const c = code('AMX');
  const name = medicineNameFor(c);
  await page.getByRole('button', { name: m.add }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(m.labels.code, { exact: true }).fill(c);
  await dialog.getByLabel(m.labels.name, { exact: true }).fill(name);
  await dialog.getByLabel(m.labels.strength, { exact: true }).fill('500 mg');
  await dialog.getByLabel(m.labels.unit, { exact: true }).selectOption({ label: m.units.CAPSULE });
  await dialog.getByLabel(m.labels.unitsPerPack, { exact: true }).fill('10');
  await dialog
    .getByLabel(m.labels.packUnit, { exact: true })
    .selectOption({ label: m.packUnits.STRIP });
  await dialog.getByLabel(m.labels.packsPerBox, { exact: true }).fill('10');
  await dialog
    .getByLabel(m.labels.schedule, { exact: true })
    .selectOption({ label: m.schedules.H });
  await dialog.getByLabel(m.labels.reorderLevel, { exact: true }).fill('40');
  await dialog.getByRole('button', { name: m.save }).click();
  await expect(page.getByText(m.added)).toBeVisible();
  await expect(dialog).toHaveCount(0);

  // found by search, with the words of the copy file
  await search(page, c);
  const row = rowOf(page, name);
  await expect(row).toBeVisible();
  // exact: the medicine's own name may hold the unit word ("... Capsule, Lupin")
  await expect(row.getByText(m.units.CAPSULE!, { exact: true })).toBeVisible();
  // three levels: capsules, a strip of 10, a box of 10 strips, sold loose (it follows the units per pack)
  await expect(row.getByText(packText('Strip', 10, 10))).toBeVisible();
  await expect(row.getByText(m.schedules.H!)).toBeVisible();

  // the same code twice is refused with a plain reason
  await page.getByRole('button', { name: m.add }).click();
  await dialog.getByLabel(m.labels.code, { exact: true }).fill(c);
  await dialog.getByLabel(m.labels.name, { exact: true }).fill('Duplicate');
  await dialog.getByRole('button', { name: m.save }).click();
  await expect(dialog.getByText(m.errors.conflicts.CODE_USED!)).toBeVisible();
  await dialog.getByRole('button', { name: m.cancel }).click();

  // Edit: the code is fixed; change the name and the pack size
  await row.getByRole('button', { name: new RegExp(m.edit) }).click();
  await expect(dialog.getByLabel(m.labels.code, { exact: true })).toBeDisabled();
  const renamed = `${name} forte`;
  await dialog.getByLabel(m.labels.name, { exact: true }).fill(renamed);
  await dialog.getByLabel(m.labels.unitsPerPack, { exact: true }).fill('20');
  await dialog.getByRole('button', { name: m.save }).click();
  await expect(page.getByText(m.saved)).toBeVisible();
  await expect(rowOf(page, renamed).getByText(packText('Strip', 20, 10))).toBeVisible();

  // a bad pack size is explained and nothing is saved
  await rowOf(page, renamed)
    .getByRole('button', { name: new RegExp(m.edit) })
    .click();
  await dialog.getByLabel(m.labels.unitsPerPack, { exact: true }).fill('0');
  await dialog.getByRole('button', { name: m.save }).click();
  await expect(dialog.getByText(m.errors.reasons.OUT_OF_RANGE!)).toBeVisible();
  await dialog.getByRole('button', { name: m.cancel }).click();

  // switch off: it leaves the Active filter and shows under Switched off (never deleted)
  await rowOf(page, renamed)
    .getByRole('button', { name: new RegExp(m.edit) })
    .click();
  await dialog.getByLabel(new RegExp(`^${m.labels.active}`)).uncheck();
  await dialog.getByRole('button', { name: m.save }).click();
  await expect(page.getByText(m.saved)).toBeVisible();
  const status = page.getByRole('group', { name: m.statusLabel });
  await status.getByRole('button', { name: m.status.true! }).click();
  await expect(rowOf(page, renamed)).toHaveCount(0);
  await status.getByRole('button', { name: m.status.false! }).click();
  await expect(rowOf(page, renamed)).toBeVisible();
});

test('a PharmacyAdmin switches a medicine off for the branch and the branch filter finds it', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy');
  await openFromMenu(page, copy.pharmacy.nav.items.medicines!);
  const c = code('BRN');
  const name = medicineNameFor(c);
  await page.getByRole('button', { name: m.add }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(m.labels.code, { exact: true }).fill(c);
  await dialog.getByLabel(m.labels.name, { exact: true }).fill(name);
  await dialog.getByRole('button', { name: m.save }).click();
  await expect(page.getByText(m.added)).toBeVisible();

  await search(page, c);
  await rowOf(page, name)
    .getByRole('button', { name: new RegExp(m.edit) })
    .click();
  // the branches the person works in can be changed
  const boxes = dialog.getByRole('checkbox', { name: /^Available in / });
  await expect(boxes.first()).toBeEnabled();
  await boxes.first().click();
  await expect(boxes.first()).not.toBeChecked();
  await expect(page.getByText(m.branchSaved)).toBeVisible();
  await dialog.getByRole('button', { name: m.cancel }).click();
  await expect(rowOf(page, name).getByText(m.branchesOff.replace('{n}', '1'))).toBeVisible();

  // the branch filter: "Switched off in" my branch shows it, "Available in" does not
  await page.getByLabel(m.branchFilterLabel).selectOption({ label: m.branchFilter.no! });
  await expect(rowOf(page, name)).toBeVisible();
  await page.getByLabel(m.branchFilterLabel).selectOption({ label: m.branchFilter.yes! });
  await expect(rowOf(page, name)).toHaveCount(0);
});

test('a Pharmacist may read and download but not add, edit or upload', async () => {
  const page = pharmacist.page;
  await page.goto('/app/pharmacy');
  await openFromMenu(page, copy.pharmacy.nav.items.medicines!);
  await expect(page).toHaveURL(/tab=medicines/);
  await expect(menuLink(page, copy.pharmacy.nav.items.medicines)).toBeVisible();
  await expect(page.getByRole('searchbox', { name: m.searchLabel })).toBeVisible();
  await expect(page.getByRole('button', { name: m.add })).toHaveCount(0);
  await expect(page.getByRole('link', { name: m.upload })).toHaveCount(0);
  await expect(page.getByRole('button', { name: new RegExp(`${m.edit}$`) })).toHaveCount(0);
  await expect(page.getByRole('link', { name: m.download })).toBeVisible();
  // the download is an Excel file
  const res = await page.request.get('/api/staff/pharmacy/medicines/export');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('spreadsheetml');
  // the upload page sends a person without the write permission away
  await page.goto('/app/settings/upload-lists');
  await expect(page).toHaveURL(/notice=no-permission/);
});

test('a PharmacyAdmin uploads a medicine list: preview, approve, save, and the medicine is in the list', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy');
  await openFromMenu(page, copy.pharmacy.nav.items.medicines!);
  await page.getByRole('link', { name: m.upload }).click();
  await expect(page).toHaveURL(/\/app\/settings\/upload-lists$/);
  // only the two Pharmacy lists are offered (never the OPD lists), and the sample file is a real Excel file
  await expect(
    page.getByLabel(copy.imports.typeLabel, { exact: true }).locator('option'),
  ).toHaveText([copy.imports.types.MEDICINES!, copy.imports.types.SUPPLIERS!]);
  const sample = await page.request.get('/api/staff/imports/templates/MEDICINES');
  expect(sample.status()).toBe(200);
  expect((await sample.body()).subarray(0, 2).toString()).toBe('PK');

  // an OLD-style row (five columns) and a new-style row, one bad pack size
  const good = code('UPL');
  const old = code('OLD');
  const bad = code('BAD');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Data');
  sheet.addRow([
    'Code',
    'Name',
    'Composition',
    'Form',
    'Active',
    'Strength',
    'Unit',
    'Units per pack',
    'Manufacturer',
    'Schedule',
    'HSN code',
    'Reorder level',
  ]);
  sheet.addRow([
    good,
    medicineNameFor(good),
    'Cetirizine',
    'Tablet',
    'Yes',
    '10 mg',
    'TABLET',
    15,
    'Acme',
    'H',
    '3004',
    25,
  ]);
  sheet.addRow([old, medicineNameFor(old), '', '', 'Yes']);
  sheet.addRow([bad, medicineNameFor(bad), '', '', 'Yes', '', '', 0]);
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

  // the page is rendered on the server first; wait until it is interactive before choosing the file
  await page.waitForLoadState('networkidle');
  await page.getByLabel(copy.imports.fileLabel).setInputFiles({
    name: 'medicines.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  });
  await page.getByRole('button', { name: copy.imports.upload }).click();
  // the preview: two rows can be saved, one has a problem and is left out
  await expect(page.getByText(copy.imports.states.checked)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(copy.imports.rowReasons.UNITS_PER_PACK_INVALID!)).toBeVisible();
  await page.getByRole('button', { name: copy.imports.approve }).click();
  await expect(
    page.getByRole('region', { name: /^This upload/ }).getByText(copy.imports.states.approved),
  ).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: copy.imports.save }).click();
  await expect(
    page.getByRole('region', { name: /^This upload/ }).getByText(copy.imports.states.saved),
  ).toBeVisible({ timeout: 60_000 });

  // back on the Pharmacy page the uploaded medicine is listed with its new columns; the bad one is not
  await page.goto('/app/pharmacy?tab=medicines');
  await search(page, good);
  const row = rowOf(page, medicineNameFor(good));
  await expect(row).toBeVisible();
  await expect(
    row.getByText(
      `${m.packLine.replace('{pack}', m.packDefault).replace('{n}', '15')} · ${m.soldLoose}`,
    ),
  ).toBeVisible();
  await expect(row.getByText(m.schedules.H!)).toBeVisible();
  await search(page, old);
  await expect(rowOf(page, medicineNameFor(old))).toBeVisible();
  await search(page, bad);
  await expect(page.getByText(m.empty)).toBeVisible();
});

for (const size of [
  { name: 'phone', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'wide', width: 1440, height: 900 },
]) {
  test(`the Medicines tab fits a ${size.name} screen without sideways scrolling`, async () => {
    const page = admin.page;
    await page.goto('/app/pharmacy');
    await openFromMenu(page, copy.pharmacy.nav.items.medicines!);
    await page.setViewportSize({ width: size.width, height: size.height });
    await expect(page.getByRole('searchbox', { name: m.searchLabel })).toBeVisible();
    await expect(page.getByRole('button', { name: m.add })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    // the dialog also fits
    await page.getByRole('button', { name: m.add }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel(m.labels.name, { exact: true })).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(size.width);
    await page.setViewportSize({ width: 1280, height: 720 });
  });
}
