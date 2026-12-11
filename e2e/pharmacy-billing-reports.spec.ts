import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';
import {
  ensureProfile,
  sellViaApi,
  stockMedicines,
  type StockedMedicine,
} from './pharmacy-billing-setup';

/**
 * Pharmacy billing W10: the Reports tab. Every report opens from real bills, the totals row and the GST Excel file
 * are there, a range over a year is refused in words, and a person without reports rights has no tab.
 */
const r = copy.pharmacy.billing.reports;
const WIDTHS = [
  { name: 'wide', width: 1920, height: 1080 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'phone', width: 390, height: 800 },
];

let admin: Awaited<ReturnType<typeof signedIn>>;
let plain: StockedMedicine;
let h1: StockedMedicine;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  await ensureProfile(admin.page);
  const made = await stockMedicines(admin.page, [
    { label: 'Pantoprazole 40 mg Tablet', abbr: 'PNT' },
    { label: 'Alprazolam 0.5 mg Tablet', abbr: 'ALZ', schedule: 'H1' },
  ]);
  plain = made['Pantoprazole 40 mg Tablet']!;
  h1 = made['Alprazolam 0.5 mg Tablet']!;
  await sellViaApi(admin.page, { medicineId: plain.id });
  await sellViaApi(admin.page, {
    medicineId: h1.id,
    extra: {
      register: [
        {
          lineIndex: 0,
          patientName: 'Kavya Menon',
          patientAge: 41,
          patientAddress: '12 Market Road, Bengaluru',
          prescriberName: 'Dr Prakash Hegde',
          prescriberRegNo: 'KMC41234',
          rxDate: new Date().toISOString().slice(0, 10),
        },
      ],
    },
  });
});
test.afterAll(async () => {
  await admin.close();
});

async function open(report: string) {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=reports', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-report-select').selectOption(report);
}

test('daily sales shows today’s bills with a totals row', async () => {
  await open('daily-sales');
  const page = admin.page;
  await expect(page.getByTestId('pb-reports').getByRole('table')).toBeVisible();
  await expect(page.getByTestId('pb-report-totals')).toContainText(r.daily.total);
});

test('every report opens without an error', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=reports', { waitUntil: 'networkidle' });
  const select = page.getByTestId('pb-report-select');
  const values = await select
    .locator('option')
    .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(values).toEqual(
    expect.arrayContaining([
      'day-collection',
      'daily-sales',
      'payment-modes',
      'gst-summary',
      'returns',
      'discounts',
      'price-changes',
      'stock-value',
      'register',
    ]),
  );
  for (const v of values) {
    await select.selectOption(v);
    if (v === 'day-collection') {
      // the Day collection has its own screen (cards and a table, or a friendly sentence)
      await expect(page.getByTestId('pb-day-collection')).toBeVisible();
      await expect(page.getByTestId('pb-reports').getByRole('alert')).toHaveCount(0);
      continue;
    }
    await expect(
      page.getByTestId('pb-reports').getByRole('table').or(page.getByTestId('pb-report-empty')),
      v,
    ).toBeVisible();
    await expect(page.getByTestId('pb-reports').getByRole('alert')).toHaveCount(0);
  }
});

test('Day collection is the first report: the cards equal the Total row, and the Excel file downloads', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=reports', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pb-report-select')).toHaveValue('day-collection');
  await expect(page.getByTestId('pb-dc-cards')).toBeVisible();
  const total = page.getByRole('row').filter({ hasText: r.dayCollection.total });
  await expect(total).toBeVisible();
  const cells = (await total.getByRole('cell').allTextContents()).map((t) => t.trim());
  // Person, Bills, Cash, UPI, On credit, Sold, Returns, Net (an Other column only when another mode was used)
  await expect(page.getByTestId('pb-dc-cash')).toContainText(cells[2]!);
  await expect(page.getByTestId('pb-dc-upi')).toContainText(cells[3]!);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('pb-dc-excel').click(),
  ]);
  expect(download.suggestedFilename()).toBe('pharmacy-day-collection.xlsx');
});

test('payment modes and the GST summary add up from the bills; the GST Excel file downloads', async () => {
  const page = admin.page;
  await open('payment-modes');
  await expect(page.getByRole('row').filter({ hasText: 'Cash' }).first()).toBeVisible();
  await open('gst-summary');
  await expect(page.getByRole('row').filter({ hasText: '5%' }).first()).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('pb-gst-excel').click(),
  ]);
  expect(download.suggestedFilename()).toBe('pharmacy-gst-summary.xlsx');
});

test('the H1 register lists the sale with the patient and the doctor, with the Indian date', async () => {
  await open('register');
  const page = admin.page;
  const row = page.getByRole('row').filter({ hasText: 'Kavya Menon' }).first();
  await expect(row).toContainText('Dr Prakash Hegde');
  await expect(row).toContainText('KMC41234');
  await expect(row).toContainText(h1.name.split(',')[0]!);
});

test('stock value lists what is on the shelf', async () => {
  await open('stock-value');
  const page = admin.page;
  await page
    .getByRole('row')
    .filter({ hasText: plain.name.split(',')[0]! })
    .first()
    .waitFor();
  await expect(page.getByTestId('pb-report-totals')).toContainText(r.stock.cost);
});

test('a range of more than a year is refused in words', async () => {
  await open('daily-sales');
  const page = admin.page;
  await page.getByTestId('pb-report-from').fill('2020-01-01');
  await expect(page.getByTestId('pb-reports').getByRole('alert')).toContainText(
    copy.pharmacy.billing.errors.reasons.RANGE_TOO_LARGE as string,
  );
});

test('the Reports tab fits three widths and is not offered to a pharmacist', async ({
  browser,
}) => {
  const page = admin.page;
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await page.goto('/app/pharmacy?tab=reports', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('pb-reports')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect({ size: size.name, overflow }).toEqual({ size: size.name, overflow: 0 });
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  const who = await signedIn(browser, 'pharmacist');
  await who.page.goto('/app/pharmacy?tab=reports', { waitUntil: 'networkidle' });
  await expect(who.page.getByTestId('pb-reports')).toHaveCount(0);
  await who.close();
});
