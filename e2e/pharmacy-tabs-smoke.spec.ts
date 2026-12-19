import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';
import { menuLink } from './pharmacy-menu';

/**
 * Pharmacy hardening (Part 19): a look at every Pharmacy page (one per sidebar item), as the Pharmacy Admin, and a look
 * at what the Pharmacist and hospital staff outside the pharmacy may reach. It checks that each screen opens, shows
 * its own heading or tab, throws no error, and never scrolls sideways at a phone, tablet and wide width.
 * (The new billing parts have no screen yet; their checks are the API specs and the Postman collection.)
 */
const tabs = copy.pharmacy.nav.items;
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
        // every list is its own page now (the sidebar links to ?tab=): open it by address at each width
        await page.goto(`/app/pharmacy?tab=${tab}`);
        await expect(
          page.getByRole('heading', { level: 1, name: tabs[tab], exact: true }),
        ).toBeVisible();
        if (size.name === 'wide') {
          // on a wide screen the sidebar is there: the item of this page is the current one
          await expect(menuLink(page, tabs[tab]!)).toHaveAttribute('aria-current', 'page');
        }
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

  test('the one Upload lists page opens for the Pharmacy Admin, and the old Pharmacy address leads there', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    const response = await page.goto('/app/pharmacy/upload');
    expect(response?.status()).toBeLessThan(400);
    await expect(page).toHaveURL(/\/app\/settings\/upload-lists/);
    await expect(page.locator('main')).toBeVisible();
    await close();
  });
});

test.describe('who reaches the Pharmacy', () => {
  test('the Pharmacist has the working tabs but not the admin-only ones', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'pharmacist');
    await expect(menuLink(page, tabs.medicines)).toBeVisible();
    await expect(menuLink(page, tabs.orders)).toHaveCount(0);
    await expect(menuLink(page, tabs.opening)).toHaveCount(0);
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
