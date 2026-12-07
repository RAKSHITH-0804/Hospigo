import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';

/**
 * Pharmacy hardening (Part 19): a click-through of every Pharmacy tab built so far, as the Pharmacy Admin, and a look
 * at what the Pharmacist and hospital staff outside the pharmacy may reach. It checks that each screen opens, shows
 * its own heading or tab, throws no error, and never scrolls sideways at a phone, tablet and wide width.
 * (The new billing parts have no screen yet; their checks are the API specs and the Postman collection.)
 */
const tabs = copy.pharmacy.tabs;
const WIDTHS = [
  { name: 'phone', width: 390, height: 800 },
  { name: 'tablet', width: 820, height: 1100 },
  { name: 'wide', width: 1920, height: 1080 },
];
const noSideScroll = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('Pharmacy tabs', () => {
  for (const tab of [
    'medicines',
    'suppliers',
    'stock',
    'opening',
    'inbox',
    'orders',
    'transfers',
    'changes',
  ]) {
    test(`the Pharmacy Admin opens the ${tab} tab at three widths without errors or sideways scrolling`, async ({
      browser,
    }) => {
      const { page, close } = await signedIn(browser, 'pharmacyadmin');
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      for (const size of WIDTHS) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.goto('/app/pharmacy');
        const trigger = page.getByRole('tab', { name: tabs[tab], exact: true });
        await expect(trigger).toBeVisible();
        await trigger.click();
        await expect(trigger).toHaveAttribute('aria-selected', 'true');
        await page.waitForLoadState('networkidle');
        expect({ tab, size: size.name, overflow: await noSideScroll(page) }).toEqual({
          tab,
          size: size.name,
          overflow: 0,
        });
      }
      expect(errors).toEqual([]);
      await close();
    });
  }

  test('the upload page of the Pharmacy lists opens', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    const response = await page.goto('/app/pharmacy/upload');
    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator('main')).toBeVisible();
    await close();
  });
});

test.describe('who reaches the Pharmacy', () => {
  test('the Pharmacist has the working tabs but not the admin-only ones', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'pharmacist');
    await expect(page.getByRole('tab', { name: tabs.medicines, exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: tabs.orders, exact: true })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: tabs.opening, exact: true })).toHaveCount(0);
    await close();
  });

  test('reception has no Pharmacy in the menu and cannot open its page', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'reception');
    await expect(page.getByRole('link', { name: copy.nav.pharmacy, exact: true })).toHaveCount(0);
    await page.goto('/app/pharmacy');
    // the Pharmacy page sends a person without a Pharmacy permission back with a notice
    await expect(page).toHaveURL(/no-permission/);
    await close();
  });
});
