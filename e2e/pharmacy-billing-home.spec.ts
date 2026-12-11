import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';

/**
 * Pharmacy billing W1: the Pharmacy home tiles and the grouped tab bar, at 1920, 1366x768 and phone width.
 * Words come from the copy file; nothing is typed here.
 */
const billing = copy.pharmacy.billing;
const WIDTHS = [
  { name: 'wide', width: 1920, height: 1080 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'phone', width: 390, height: 800 },
];
const sideScroll = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('Pharmacy home', () => {
  test('the Pharmacy Admin sees the money tiles and the group labels, at three widths with no sideways scrolling', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const size of WIDTHS) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/app/pharmacy');
      await expect(page.getByTestId('pb-tile-sales')).toBeVisible();
      await expect(page.getByTestId('pb-tile-dues')).toBeVisible();
      await expect(page.getByTestId('pb-tile-low')).toBeVisible();
      await expect(page.getByTestId('pb-tile-gst')).toBeVisible();
      await expect(page.getByText(billing.groups.stock, { exact: true }).first()).toBeVisible();
      expect({ size: size.name, overflow: await sideScroll(page) }).toEqual({
        size: size.name,
        overflow: 0,
      });
    }
    expect(errors).toEqual([]);
    await close();
  });

  test('a tile opens the list behind it', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    await page.goto('/app/pharmacy');
    await page.getByTestId('pb-tile-low').click();
    await expect(page).toHaveURL(/tab=stock/);
    await expect(
      page.getByRole('tab', { name: copy.pharmacy.tabs.stock, exact: true }),
    ).toHaveAttribute('aria-selected', 'true');
    await close();
  });

  test('the Pharmacist sees stock and shift tiles but no sales or money tiles', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacist');
    await page.goto('/app/pharmacy');
    await expect(page.getByTestId('pb-tile-low')).toBeVisible();
    await expect(page.getByTestId('pb-tile-shift')).toBeVisible();
    await expect(page.getByTestId('pb-tile-sales')).toHaveCount(0);
    await expect(page.getByTestId('pb-tile-open')).toHaveCount(0);
    await close();
  });

  test('reception cannot open the Pharmacy page', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'reception');
    await page.goto('/app/pharmacy');
    await expect(page).toHaveURL(/no-permission/);
    await expect(page.getByTestId('pb-tile-sales')).toHaveCount(0);
    await close();
  });
});
