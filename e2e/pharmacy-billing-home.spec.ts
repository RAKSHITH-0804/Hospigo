import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';
import { menuLink } from './pharmacy-menu';

/**
 * The Pharmacy dashboard (the Dashboard item of the Pharmacy menu), at 1920, 1366x768 and phone width, for the Pharmacy
 * Admin and the Pharmacist. Words come from the copy file; nothing is typed here.
 */
const dash = copy.pharmacy.dashboard;
const WIDTHS = [
  { name: 'wide', width: 1920, height: 1080 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'phone', width: 390, height: 800 },
];
const sideScroll = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('Pharmacy dashboard', () => {
  test('the Pharmacy Admin sees the admin dashboard at three widths with no sideways scrolling', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const size of WIDTHS) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/app/pharmacy');
      await expect(page.getByRole('heading', { name: dash.adminTitle, level: 1 })).toBeVisible();
      await expect(page.getByTestId('pd-cards')).toBeVisible();
      await expect(page.getByTestId('pd-attention')).toBeVisible();
      await expect(page.getByTestId('pd-chart')).toBeVisible();
      // sales are real: a card when there are bills today, a friendly sentence when there are none
      await expect(
        page.getByTestId('pd-card-sales').or(page.getByTestId('pd-no-sales')),
      ).toBeVisible();
      // no shift card anywhere
      await expect(page.getByText(/shift/i)).toHaveCount(0);
      expect({ size: size.name, overflow: await sideScroll(page) }).toEqual({
        size: size.name,
        overflow: 0,
      });
    }
    expect(errors).toEqual([]);
    await close();
  });

  test('a card opens the list behind it, and the menu item is the current one', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/app/pharmacy');
    await page.getByTestId('pd-card-low').click();
    await expect(page).toHaveURL(/tab=stock/);
    await expect(menuLink(page, copy.pharmacy.nav.items.stock!)).toHaveAttribute(
      'aria-current',
      'page',
    );
    await close();
  });

  test('the Pharmacist lands on the dashboard: greeting, stock search, no money, no set-up, no shift', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacist');
    await expect(page).toHaveURL(/\/app\/pharmacy$/);
    await expect(
      page.getByRole('heading', { name: /^Good (morning|afternoon|evening), /, level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: dash.search.title })).toBeVisible();
    await expect(page.getByTestId('pd-card-low')).toBeVisible();
    await expect(page.getByTestId('pd-card-sales')).toHaveCount(0);
    await expect(page.getByTestId('pd-setup')).toHaveCount(0);
    await expect(page.getByText(/shift/i)).toHaveCount(0);
    await close();
  });

  test('reception cannot open the Pharmacy page', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'reception');
    await page.goto('/app/pharmacy');
    await expect(page).toHaveURL(/no-permission/);
    await expect(page.getByTestId('pd-card-low')).toHaveCount(0);
    await close();
  });
});
