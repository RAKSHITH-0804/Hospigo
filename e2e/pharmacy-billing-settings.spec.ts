import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';

/**
 * Pharmacy billing W2: the Billing settings tab (profile, licences, rules, counters) at 1920, 1366x768 and phone width.
 * Words come from the copy file; nothing is typed here.
 */
const settings = copy.pharmacy.billing.settings;
const WIDTHS = [
  { name: 'wide', width: 1920, height: 1080 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'phone', width: 390, height: 800 },
];
const sideScroll = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('Billing settings', () => {
  test('the Pharmacy Admin sees all four blocks at three widths with no sideways scrolling', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const size of WIDTHS) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/app/pharmacy?tab=settings');
      await expect(page.getByRole('heading', { name: settings.profile.title })).toBeVisible();
      await expect(page.getByRole('heading', { name: settings.licences.title })).toBeVisible();
      await expect(page.getByRole('heading', { name: settings.rules.title })).toBeVisible();
      await expect(page.getByRole('heading', { name: settings.counters.title })).toBeVisible();
      expect({ size: size.name, overflow: await sideScroll(page) }).toEqual({
        size: size.name,
        overflow: 0,
      });
    }
    expect(errors).toEqual([]);
    await close();
  });

  test('the number format preview shows the next bill number', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    await page.goto('/app/pharmacy?tab=settings');
    await page.getByRole('button', { name: settings.profile.preview }).click();
    await expect(page.getByTestId('pb-preview-bill')).toBeVisible();
    await close();
  });

  test('the Pharmacist has no Billing settings tab', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'pharmacist');
    await page.goto('/app/pharmacy');
    await expect(
      page.getByRole('tab', { name: copy.pharmacy.tabs.settings, exact: true }),
    ).toHaveCount(0);
    await close();
  });
});
