import { expect, test, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { copy, signedIn } from './helpers';
import { runTail, supplierNameFor } from './realistic';
import { menuLink, openFromMenu, menuLabels } from './pharmacy-menu';

/**
 * Pharmacy P1-2: the Suppliers tab. A PharmacyAdmin adds, edits, switches off and filters suppliers and
 * uploads a list; a Pharmacist may only read and download; the tab fits phone, tablet and wide screens.
 * Every supplier is made with a code of its own, so runs never collide.
 */
const s = copy.pharmacy.suppliers;
const suffix = runTail();
let n = 0;
const code = (p: string) => `${p}${suffix}${(n += 1)}`;

test.describe.configure({ mode: 'serial' });

// One sign-in per person for the whole file (the sign-in is rate limited per minute).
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

const rowOf = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });

async function openTab(page: Page) {
  // by address, so it also works at phone width (the sidebar is a drawer there)
  await page.goto('/app/pharmacy?tab=suppliers');
  await expect(page.getByRole('searchbox', { name: s.searchLabel })).toBeVisible();
}

const search = (page: Page, text: string) =>
  page.getByRole('searchbox', { name: s.searchLabel }).fill(text);

test('the Pharmacy page has a Suppliers tab next to Medicines', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy');
  // the tabs of the PharmacyAdmin, in the order of the page: Suppliers sits right after Medicines
  await expect(menuLink(page, copy.pharmacy.nav.items.suppliers!)).toBeVisible();
  const names = await menuLabels(page);
  const at = names.indexOf(copy.pharmacy.nav.items.medicines!);
  expect(at).toBeGreaterThanOrEqual(0);
  expect(names[at + 1]).toBe(copy.pharmacy.nav.items.suppliers!);
  expect(names).toContain(copy.pharmacy.nav.items.stock!);
});

test('a PharmacyAdmin adds a supplier, edits it, switches it off and finds it by filter', async () => {
  const page = admin.page;
  await openTab(page);
  const c = code('SUP');
  const name = supplierNameFor(c);
  await page.getByRole('button', { name: s.add }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(s.labels.code, { exact: true }).fill(c);
  await dialog.getByLabel(s.labels.name, { exact: true }).fill(name);
  await dialog.getByLabel(s.labels.contactPerson, { exact: true }).fill('R. Kumar');
  await dialog.getByLabel(s.labels.phone, { exact: true }).fill('+91 98765 43210');
  await dialog.getByLabel(s.labels.gstin, { exact: true }).fill('free text GSTIN');
  await dialog.getByRole('button', { name: s.save }).click();
  await expect(page.getByText(s.added)).toBeVisible();
  await expect(dialog).toHaveCount(0);

  await search(page, c);
  const row = rowOf(page, name);
  await expect(row).toBeVisible();
  await expect(row.getByText('R. Kumar')).toBeVisible();
  await expect(row.getByText('free text GSTIN')).toBeVisible();

  // the same code twice is refused with a plain reason
  await page.getByRole('button', { name: s.add }).click();
  await dialog.getByLabel(s.labels.code, { exact: true }).fill(c);
  await dialog.getByLabel(s.labels.name, { exact: true }).fill('Duplicate');
  await dialog.getByRole('button', { name: s.save }).click();
  await expect(dialog.getByText(s.errors.conflicts.CODE_USED!)).toBeVisible();
  await dialog.getByRole('button', { name: s.cancel }).click();

  // Edit: the code is fixed; change the name; a bad email is explained and nothing is saved
  await row.getByRole('button', { name: new RegExp(s.edit) }).click();
  await expect(dialog.getByLabel(s.labels.code, { exact: true })).toBeDisabled();
  await dialog.getByLabel(s.labels.email, { exact: true }).fill('not-an-email');
  await dialog.getByRole('button', { name: s.save }).click();
  await expect(dialog.getByText(s.errors.reasons.EMAIL_INVALID!)).toBeVisible();
  const renamed = `${name} Ltd`;
  await dialog
    .getByLabel(s.labels.email, { exact: true })
    .fill('orders@sahyadri-pharma.example.org');
  await dialog.getByLabel(s.labels.name, { exact: true }).fill(renamed);
  await dialog.getByRole('button', { name: s.save }).click();
  await expect(page.getByText(s.saved)).toBeVisible();
  await expect(rowOf(page, renamed)).toBeVisible();

  // switch off: it leaves the Active filter and shows under Switched off (never deleted)
  await rowOf(page, renamed)
    .getByRole('button', { name: new RegExp(s.edit) })
    .click();
  await dialog.getByLabel(new RegExp(`^${s.labels.active}`)).uncheck();
  await dialog.getByRole('button', { name: s.save }).click();
  await expect(page.getByText(s.saved)).toBeVisible();
  const status = page.getByRole('group', { name: s.statusLabel });
  await status.getByRole('button', { name: s.status.true! }).click();
  await expect(rowOf(page, renamed)).toHaveCount(0);
  await status.getByRole('button', { name: s.status.false! }).click();
  await expect(rowOf(page, renamed)).toBeVisible();
});

test('a Pharmacist may read and download but not add, edit or upload', async () => {
  const page = pharmacist.page;
  await openTab(page);
  await expect(page.getByRole('button', { name: s.add })).toHaveCount(0);
  await expect(page.getByRole('link', { name: s.upload })).toHaveCount(0);
  await expect(page.getByRole('button', { name: new RegExp(`${s.edit}$`) })).toHaveCount(0);
  await expect(page.getByRole('link', { name: s.download })).toBeVisible();
  const res = await page.request.get('/api/staff/pharmacy/suppliers/export');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('spreadsheetml');
});

test('a PharmacyAdmin uploads a supplier list: preview, approve, save, and the supplier is in the list', async () => {
  const page = admin.page;
  await openTab(page);
  await page.getByRole('link', { name: s.upload }).click();
  await expect(page).toHaveURL(/\/app\/settings\/upload-lists$/);
  // the page is rendered on the server first; wait until it is interactive before choosing anything
  await page.waitForLoadState('networkidle');
  await page.getByLabel(copy.imports.typeLabel, { exact: true }).selectOption('SUPPLIERS');
  const sample = await page.request.get('/api/staff/imports/templates/SUPPLIERS');
  expect(sample.status()).toBe(200);
  expect((await sample.body()).subarray(0, 2).toString()).toBe('PK');

  const good = code('UPL');
  const small = code('MIN');
  const bad = code('BAD');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Data');
  sheet.addRow([
    'Code',
    'Name',
    'Contact person',
    'Phone',
    'Email',
    'Address',
    'GSTIN',
    'Drug licence no',
    'Active',
  ]);
  sheet.addRow([
    good,
    supplierNameFor(good),
    'A. Rao',
    '98765 43210',
    'a@rao.example',
    '1 Road',
    'GST-X',
    'DL-X',
    'Yes',
  ]);
  sheet.addRow([small, supplierNameFor(small)]);
  sheet.addRow([bad, supplierNameFor(bad), '', 'call me']);
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

  await page.getByLabel(copy.imports.fileLabel).setInputFiles({
    name: 'suppliers.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  });
  await page.getByRole('button', { name: copy.imports.upload }).click();
  await expect(page.getByText(copy.imports.states.checked)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(copy.imports.rowReasons.PHONE_INVALID!)).toBeVisible();
  await page.getByRole('button', { name: copy.imports.approve }).click();
  await expect(
    page.getByRole('region', { name: /^This upload/ }).getByText(copy.imports.states.approved),
  ).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: copy.imports.save }).click();
  await expect(
    page.getByRole('region', { name: /^This upload/ }).getByText(copy.imports.states.saved),
  ).toBeVisible({ timeout: 60_000 });

  await page.goto('/app/pharmacy?tab=medicines');
  await openFromMenu(page, copy.pharmacy.nav.items.suppliers!);
  await search(page, good);
  const row = rowOf(page, supplierNameFor(good)).filter({ hasText: good });
  await expect(row).toBeVisible();
  await expect(row.getByText('A. Rao')).toBeVisible();
  await expect(row.getByText('GST-X')).toBeVisible();
  await search(page, small);
  // by code too: two codes may draw the same made-up name
  await expect(rowOf(page, supplierNameFor(small)).filter({ hasText: small })).toBeVisible();
  await search(page, bad);
  await expect(page.getByText(s.empty)).toBeVisible();
});

for (const size of [
  { name: 'phone', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'wide', width: 1440, height: 900 },
]) {
  test(`the Suppliers tab fits a ${size.name} screen without sideways scrolling`, async () => {
    const page = admin.page;
    await page.setViewportSize({ width: size.width, height: size.height });
    await openTab(page);
    await expect(page.getByRole('button', { name: s.add })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: s.add }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel(s.labels.name, { exact: true })).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(size.width);
    await page.setViewportSize({ width: 1280, height: 720 });
  });
}
