import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';

/**
 * Settings > Pharmacy (the pharmacy set-up lives here, away from the daily work screens): the seven pages, at 1920,
 * 1366x768 and phone width, and who may open them. Words come from the copy file; nothing is typed here.
 */
const settings = copy.pharmacy.billing.settings;
const sections = copy.settings.sections;
const WIDTHS = [
  { name: 'wide', width: 1920, height: 1080 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'phone', width: 390, height: 800 },
];
const sideScroll = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const PAGES: Array<{ id: string; heading: string }> = [
  { id: 'pharmacy-profile', heading: settings.profile.title },
  { id: 'pharmacy-licences', heading: settings.licences.title },
  { id: 'pharmacy-numbering', heading: settings.profile.numberingTitle },
  { id: 'pharmacy-rules', heading: settings.rules.title },
  { id: 'pharmacy-prescriptions', heading: sections.pharmacyPrescriptions! },
  { id: 'pharmacy-stock', heading: sections.pharmacyStock! },
  { id: 'pharmacy-orders', heading: copy.pharmacy.orders.settings.title },
];

test.describe('Settings > Pharmacy', () => {
  test('the Pharmacy Admin opens all seven pages at three widths with no sideways scrolling', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const size of WIDTHS) {
      await page.setViewportSize({ width: size.width, height: size.height });
      for (const p of PAGES) {
        await page.goto(`/app/settings/${p.id}`);
        await expect(page.getByRole('heading', { name: p.heading }).first()).toBeVisible();
        expect({ size: size.name, page: p.id, overflow: await sideScroll(page) }).toEqual({
          size: size.name,
          page: p.id,
          overflow: 0,
        });
      }
    }
    expect(errors).toEqual([]);
    await close();
  });

  test('the Settings menu item leads a Pharmacy Admin to the Pharmacy pages', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/app/pharmacy');
    // Settings is part of the hospital menu: leave Pharmacy mode first
    await page.getByTestId('hospital-menu-link').click();
    await page
      .locator('nav.shell-nav')
      .getByRole('link', { name: copy.nav.settings, exact: true })
      .click();
    // Settings opens the category hub; its Pharmacy card leads to the Pharmacy pages
    await expect(page).toHaveURL(/\/app\/settings$/);
    await page
      .getByRole('navigation', { name: copy.settings.hubAria })
      .getByRole('link', { name: new RegExp(`^${copy.settings.categories.pharmacy}`) })
      .click();
    await expect(page).toHaveURL(/\/app\/settings\/pharmacy-profile/);
    await close();
  });

  test('the number format preview shows the next bill number', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    await page.goto('/app/settings/pharmacy-numbering');
    await page.getByRole('button', { name: settings.profile.preview }).click();
    await expect(page.getByTestId('pb-preview-bill')).toBeVisible();
    await close();
  });

  test('the working pages show no settings, only a link for people who may change them', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacyadmin');
    await page.goto('/app/pharmacy?tab=stock', { waitUntil: 'networkidle' });
    await expect(page.getByLabel(copy.pharmacy.stock.settings.label)).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: copy.pharmacy.nav.changeInSettings }).first(),
    ).toBeVisible();
    await close();
  });

  test('the Pharmacist has no Settings and is sent back from a Pharmacy settings page', async ({
    browser,
  }) => {
    const { page, close } = await signedIn(browser, 'pharmacist');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/app/pharmacy');
    await expect(
      page.locator('nav.shell-nav').getByRole('link', { name: copy.nav.settings, exact: true }),
    ).toHaveCount(0);
    await page.goto('/app/settings/pharmacy-profile');
    await expect(page).toHaveURL(/no-permission/);
    await close();
  });
});
