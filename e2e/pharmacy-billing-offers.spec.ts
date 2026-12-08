import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';
import { ensureProfile, stockMedicines, type StockedMedicine } from './pharmacy-billing-setup';
import { runTail } from './realistic';

/**
 * Pharmacy billing W7: the Offers tab. An automatic offer and a coupon offer for one medicine only (so no other test
 * is touched), the discount in the counter, a coupon that is used up, and the lock of a used offer.
 */
const o = copy.pharmacy.billing.offers;
const f = o.form;
const tail = runTail();
const dayOf = (plusDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() + plusDays * 86_400_000),
  );

let admin: Awaited<ReturnType<typeof signedIn>>;
let med: StockedMedicine;
const autoName = `Monsoon saving on Cetirizine ${tail}`;
const couponName = `Customer coupon on Cetirizine ${tail}`;
const code = `COUGH${tail}`;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  admin = await signedIn(browser, 'pharmacyadmin');
  await ensureProfile(admin.page);
  med = (await stockMedicines(admin.page, [{ label: 'Cetirizine 10 mg Tablet', abbr: 'CTZ' }]))[
    'Cetirizine 10 mg Tablet'
  ]!;
});
test.afterAll(async () => {
  await admin.close();
});

async function addOffer(
  page: Page,
  v: { name: string; percent?: string; amount?: string; coupon?: string; maxUses?: string },
) {
  await page.goto('/app/pharmacy?tab=offers', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-offer-add').click();
  const form = page.getByTestId('pb-offer-form');
  await form.getByLabel(f.name).fill(v.name);
  if (v.amount) {
    await form.getByLabel(f.kind).selectOption('AMOUNT');
    await form.getByTestId('pb-offer-amount').fill(v.amount);
  } else {
    await form.getByTestId('pb-offer-percent').fill(v.percent!);
  }
  await form.getByTestId('pb-offer-from').fill(dayOf(0));
  await form.getByTestId('pb-offer-to').fill(dayOf(30));
  await form.getByLabel(f.appliesTo).selectOption('ITEMS');
  await form.getByTestId('pb-offer-find').fill(med.code);
  await page.getByRole('button', { name: new RegExp(med.code) }).click();
  if (v.coupon) {
    await form.getByLabel(f.mode).selectOption('COUPON');
    await form.getByTestId('pb-offer-coupon').fill(v.coupon);
  }
  if (v.maxUses) await form.getByTestId('pb-offer-maxuses').fill(v.maxUses);
  await form.getByTestId('pb-offer-save').click();
  await expect(form).toHaveCount(0);
}

async function counterWith(page: Page, couponCode?: string) {
  await page.goto('/app/pharmacy/counter', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-search').fill(med.name.slice(0, 12));
  await page.getByTestId('pb-result').filter({ hasText: med.code }).click();
  await expect(page.getByTestId('pb-total')).toBeVisible();
  if (couponCode)
    await page.getByLabel(copy.pharmacy.billing.counter.extras.coupon).fill(couponCode);
}

test('an automatic 10 percent offer for one medicine is listed and the counter gives it by itself', async () => {
  const page = admin.page;
  await addOffer(page, { name: autoName, percent: '10' });
  const row = page.getByRole('row').filter({ hasText: autoName });
  await expect(row).toContainText('10% off');
  await expect(row).toContainText(o.automatic);
  await counterWith(page);
  await expect(page.getByTestId('pb-total')).toContainText('90.00');
});

test('switching the offer off takes the discount away again', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=offers', { waitUntil: 'networkidle' });
  await page.getByRole('row').filter({ hasText: autoName }).getByTestId('pb-offer-edit').click();
  const form = page.getByTestId('pb-offer-form');
  await expect(form.getByTestId('pb-offer-active')).toBeChecked();
  await form.getByTestId('pb-offer-active').uncheck();
  await form.getByTestId('pb-offer-save').click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: autoName })).toContainText(o.off);
  await counterWith(page);
  await expect(page.getByTestId('pb-total')).toContainText('100.00');
});

test('a coupon of 20 rupees that can be used once: it works once, then it is used up', async () => {
  const page = admin.page;
  await addOffer(page, { name: couponName, amount: '20', coupon: code, maxUses: '1' });
  await expect(page.getByRole('row').filter({ hasText: couponName })).toContainText(code);
  await counterWith(page, code);
  await expect(page.getByTestId('pb-total')).toContainText('80.00');
  await page
    .getByTestId('pb-pay-CASH')
    .locator('xpath=ancestor::div[contains(@class,"pb-pay-amount")]')
    .getByRole('button', { name: copy.pharmacy.billing.counter.pay.fill })
    .click();
  await page.getByTestId('pb-make-bill').click();
  await expect(page.getByTestId('pb-done')).toBeVisible();
  await counterWith(page, code);
  await expect(page.getByTestId('pb-total')).toContainText('100.00');
});

test('an offer that was used keeps its amount and targets, and says so in words', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=offers', { waitUntil: 'networkidle' });
  await page.getByRole('row').filter({ hasText: couponName }).getByTestId('pb-offer-edit').click();
  const form = page.getByTestId('pb-offer-form');
  await expect(form).toContainText('This offer has been used 1 times');
  await expect(form.getByLabel(f.kind)).toBeDisabled();
  await expect(form.getByTestId('pb-offer-amount')).toBeDisabled();
  await expect(form.getByTestId('pb-offer-coupon')).toBeDisabled();
  await expect(form.getByTestId('pb-offer-maxuses')).toBeEnabled();
});

test('a coupon code that is already in use is refused in words', async () => {
  const page = admin.page;
  await page.goto('/app/pharmacy?tab=offers', { waitUntil: 'networkidle' });
  await page.getByTestId('pb-offer-add').click();
  const form = page.getByTestId('pb-offer-form');
  await form.getByLabel(f.name).fill(`Second coupon ${tail}`);
  await form.getByTestId('pb-offer-percent').fill('5');
  await form.getByTestId('pb-offer-from').fill(dayOf(0));
  await form.getByTestId('pb-offer-to').fill(dayOf(5));
  await form.getByLabel(f.mode).selectOption('COUPON');
  await form.getByTestId('pb-offer-coupon').fill(code);
  await form.getByTestId('pb-offer-save').click();
  await expect(form).toContainText(copy.pharmacy.billing.errors.reasons.COUPON_EXISTS as string);
});

test('the Offers tab is only for people who manage offers, and fits a phone', async ({
  browser,
}) => {
  const page = admin.page;
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/app/pharmacy?tab=offers', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pb-offers')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await page.setViewportSize({ width: 1366, height: 768 });
  const who = await signedIn(browser, 'pharmacist');
  await who.page.goto('/app/pharmacy?tab=offers', { waitUntil: 'networkidle' });
  await expect(who.page.getByTestId('pb-offers')).toHaveCount(0);
  await who.close();
});
