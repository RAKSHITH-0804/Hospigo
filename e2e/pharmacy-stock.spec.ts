import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';
import { medicineNameFor, runTail, supplierNameFor } from './realistic';

/**
 * Pharmacy P1-4b: the Stock tab. A PharmacyAdmin makes a supplier and a medicine, receives goods in boxes,
 * sees the stock on the shelf and in a batch, corrects the batch with a reason, and a repeat of the same
 * supplier invoice is refused in words. A Pharmacist may correct a batch but cannot receive, see receipts or cost, or change the settings.
 * The tab fits phone, tablet and wide screens. Everything is made with codes of its own, so runs never collide.
 */
const s = copy.pharmacy.stock;
const m = copy.pharmacy.medicines;
const sup = copy.pharmacy.suppliers;
const suffix = runTail();

test.describe.configure({ mode: 'serial' });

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

const medCode = `STK${suffix}`;
const medName = medicineNameFor(medCode);
const supCode = `SSUP${suffix}`;
const supName = supplierNameFor(supCode);
const invoice = `INV-${suffix}`;

async function openStock(page: Page) {
  await page.goto('/app/pharmacy');
  await page.getByRole('tab', { name: copy.pharmacy.tabs.stock!, exact: true }).click();
  await expect(page.getByRole('searchbox', { name: s.searchLabel })).toBeVisible();
}

test('the admin makes a supplier and a medicine (box of 10 strips of 10 tablets) to receive', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy');
  await page.getByRole('tab', { name: copy.pharmacy.tabs.suppliers!, exact: true }).click();
  await page.getByRole('button', { name: sup.add }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel(sup.labels.code, { exact: true }).fill(supCode);
  await dialog.getByLabel(sup.labels.name, { exact: true }).fill(supName);
  await dialog.getByRole('button', { name: sup.save }).click();
  await expect(page.getByText(sup.added)).toBeVisible();

  await page.getByRole('tab', { name: copy.pharmacy.tabs.medicines!, exact: true }).click();
  await page.getByRole('button', { name: m.add }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel(m.labels.code, { exact: true }).fill(medCode);
  await dialog.getByLabel(m.labels.name, { exact: true }).fill(medName);
  await dialog.getByLabel(m.labels.unit, { exact: true }).selectOption({ label: m.units.TABLET });
  await dialog.getByLabel(m.labels.unitsPerPack, { exact: true }).fill('10');
  await dialog
    .getByLabel(m.labels.packUnit, { exact: true })
    .selectOption({ label: m.packUnits.STRIP });
  await dialog.getByLabel(m.labels.packsPerBox, { exact: true }).fill('10');
  await dialog.getByLabel(m.labels.reorderLevel, { exact: true }).fill('40');
  await dialog.getByRole('button', { name: m.save }).click();
  await expect(page.getByText(m.added)).toBeVisible();
});

test('the admin receives 4 boxes and the shelf shows 4 boxes (400 tablets), total Rs 4,000', async () => {
  const page = admin.page;
  await openStock(page);
  await page.getByRole('button', { name: s.receive.button }).click();
  const dialog = page.getByRole('dialog');

  await dialog.getByLabel(s.receive.supplierSearch).fill(supCode);
  await dialog.getByRole('button', { name: new RegExp(supName) }).click();
  await dialog.getByLabel(s.receive.invoice).fill(invoice);
  await dialog.getByLabel(new RegExp(s.receive.medicineSearch)).fill(medCode);
  await dialog.getByRole('button', { name: new RegExp(medName) }).click();
  await dialog.getByLabel(s.receive.batch).fill(`LOT${suffix}`);
  await dialog.getByLabel(s.receive.expiry).fill('12/2031');
  await dialog.getByLabel(s.receive.receivedAs).selectOption('BOX');
  await dialog.getByLabel(s.receive.quantity, { exact: true }).fill('4');
  await dialog.getByLabel(/^Price per/).fill('1000');
  await dialog.getByLabel(s.receive.mrp).fill('130');
  await expect(dialog.getByText(`${s.receive.total}: ₹4,000.00`)).toBeVisible();

  await dialog.getByRole('button', { name: s.receive.save }).click();
  await expect(
    page.getByText(s.receive.saved.replace('{invoice}', invoice).replace('{total}', '₹4,000.00')),
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('searchbox', { name: s.searchLabel }).fill(medCode);
  const row = page.getByRole('row').filter({ has: page.getByText(medName, { exact: true }) });
  await expect(row.getByText('4 boxes', { exact: true })).toBeVisible();
  await expect(row.getByText('400 tablets in all')).toBeVisible();
});

test('the same supplier invoice again is refused in words and adds no stock', async () => {
  const page = admin.page;
  await openStock(page);
  await page.getByRole('button', { name: s.receive.button }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(s.receive.supplierSearch).fill(supCode);
  await dialog.getByRole('button', { name: new RegExp(supName) }).click();
  await dialog.getByLabel(s.receive.invoice).fill(invoice);
  await dialog.getByLabel(new RegExp(s.receive.medicineSearch)).fill(medCode);
  await dialog.getByRole('button', { name: new RegExp(medName) }).click();
  await dialog.getByLabel(s.receive.batch).fill(`LOT${suffix}B`);
  await dialog.getByLabel(s.receive.expiry).fill('12/2031');
  await dialog.getByLabel(s.receive.quantity, { exact: true }).fill('1');
  await dialog.getByLabel(/^Price per/).fill('100');
  await dialog.getByLabel(s.receive.mrp).fill('130');
  await dialog.getByRole('button', { name: s.receive.save }).click();
  await expect(dialog.getByText(s.errors.conflicts.DUPLICATE_INVOICE!)).toBeVisible();
  await dialog.getByRole('button', { name: s.receive.cancel }).click();
});

test('the batch shows its history, and a correction with a reason changes the quantity', async () => {
  const page = admin.page;
  await openStock(page);
  await page.getByRole('button', { name: s.views.batches }).click();
  await page.getByRole('searchbox', { name: s.searchLabel }).fill(`LOT${suffix}`);
  await page
    .getByRole('button', { name: /Open batch/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(s.batch.movementTypes.PURCHASE!)).toBeVisible();

  await dialog.getByLabel(/Quantity \(single/).fill('40');
  await dialog.getByLabel(s.batch.adjustReason).fill('Damaged in transit');
  await dialog.getByRole('button', { name: s.batch.adjustSave }).click();
  await expect(dialog.getByText(s.batch.adjustSaved)).toBeVisible();
  await expect(dialog.getByText(s.batch.movementTypes.ADJUSTMENT!)).toBeVisible();
  await expect(dialog.getByText('360 tablets in all')).toBeVisible();
});

test('a Pharmacist may correct a batch but cannot receive goods, see receipts, see cost or change the settings', async () => {
  const page = pharmacist.page;
  await openStock(page);
  await expect(page.getByRole('button', { name: s.receive.button })).toHaveCount(0);
  await expect(page.getByRole('button', { name: s.views.receipts })).toHaveCount(0);
  await expect(page.getByLabel(s.settings.label)).toHaveCount(0);
  await page.getByRole('button', { name: s.views.batches }).click();
  await page.getByRole('searchbox', { name: s.searchLabel }).fill(`LOT${suffix}`);
  await expect(page.getByText(`LOT${suffix}`).first()).toBeVisible();
  await expect(page.getByRole('columnheader', { name: s.batches.columns.cost })).toHaveCount(0);
  await page
    .getByRole('button', { name: /Open batch/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(s.batch.historyTitle)).toBeVisible();
  await expect(dialog.getByText(s.batch.facts.cost, { exact: true })).toHaveCount(0);
  await dialog.getByLabel(/Quantity \(single/).fill('10');
  await dialog.getByLabel(s.batch.adjustReason).fill('Recount by the pharmacist');
  await dialog.getByRole('button', { name: s.batch.adjustSave }).click();
  await expect(dialog.getByText(s.batch.adjustSaved)).toBeVisible();
  await expect(dialog.getByText('350 tablets in all')).toBeVisible();
});

for (const [label, width, height] of [
  ['phone', 375, 800],
  ['tablet', 768, 1024],
  ['wide', 1600, 900],
] as const) {
  test(`the Stock tab and the Receive form fit a ${label} screen without sideways scrolling`, async () => {
    const page = admin.page;
    await page.setViewportSize({ width, height });
    await openStock(page);
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    expect(await overflow()).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: s.receive.button }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: s.receive.cancel }).click();
    await page.setViewportSize({ width: 1280, height: 720 });
  });
}
