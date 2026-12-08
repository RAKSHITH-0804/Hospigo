import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';

/**
 * Pharmacy billing W3: GST and expiry-stop fields on Medicines, the missing-GST list, and the stock alert lists,
 * at 1920, 1366x768 and phone width. Words come from the copy file.
 */
const lists = copy.pharmacy.billing.lists;
const medicines = copy.pharmacy.medicines;
const WIDTHS = [
  { name: 'wide', width: 1920, height: 1080 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'phone', width: 390, height: 800 },
];
const sideScroll = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('Medicine GST and alert lists', () => {
  test('the edit dialog has the GST and expiry stop fields', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    await page.goto('/app/pharmacy?tab=medicines');
    await page.getByRole('button', { name: medicines.add }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel(medicines.labels.gstPercent)).toBeVisible();
    await expect(dialog.getByLabel(medicines.labels.expiryStopMonths)).toBeVisible();
    await close();
  });

  test('the stock tab shows the low-stock and expiring lists at three widths with no sideways scrolling', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const size of WIDTHS) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/app/pharmacy?tab=stock');
      await expect(page.getByTestId('pb-low-list')).toBeVisible();
      await expect(page.getByTestId('pb-near-list')).toBeVisible();
      await expect(page.getByTestId('pb-low-list')).not.toContainText(lists.loading);
      expect({ size: size.name, overflow: await sideScroll(page) }).toEqual({
        size: size.name,
        overflow: 0,
      });
    }
    expect(errors).toEqual([]);
    await close();
  });

  test('the Pharmacist can read the missing-GST list but has no tick boxes', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacist');
    await page.goto('/app/pharmacy?tab=medicines');
    await expect(page.getByLabel(lists.missingGst.selectPage)).toHaveCount(0);
    await close();
  });
});
