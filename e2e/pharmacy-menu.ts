import { expect, type Page } from '@playwright/test';
import { copy } from './helpers';

/**
 * The Pharmacy sub-menu of the sidebar (there is no tab bar in the page any more). Items are found by their words from the
 * copy file; the red badge on Prescriptions is not part of the name that is matched.
 */
const nav = (page: Page) => page.locator('nav.shell-nav').first();

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The Pharmacy entry of the MAIN menu: one plain link that opens the Pharmacy dashboard (Pharmacy mode of the sidebar). */
export const pharmacyGroup = (page: Page) =>
  nav(page).getByRole('link', { name: copy.nav.pharmacy, exact: true });

/** One link of the Pharmacy sub-menu, by its label (a link of the main menu with the same word, Dashboard, is not matched). */
export const menuLink = (page: Page, label: string) =>
  nav(page)
    .locator('a.shell-nav-sublink')
    .filter({ hasText: new RegExp(String.raw`^\s*${escape(label)}(\s*\d+)?\s*$`) });

/** Goes into Pharmacy mode when the sidebar still shows the hospital menu (the Pharmacy link opens the dashboard). */
export async function openPharmacyMenu(page: Page): Promise<void> {
  const items = nav(page).locator('a.shell-nav-sublink');
  if ((await items.count()) === 0) {
    await pharmacyGroup(page).click();
    await page.waitForLoadState('networkidle');
  }
  await expect(items.first()).toBeVisible();
}

/** Clicks one item of the Pharmacy sub-menu and waits until the page has settled. */
export async function openFromMenu(page: Page, label: string): Promise<void> {
  await openPharmacyMenu(page);
  await menuLink(page, label).click();
  await page.waitForLoadState('networkidle');
}

/** The labels of the Pharmacy sub-menu, in order (the badge is left out). */
export async function menuLabels(page: Page): Promise<string[]> {
  await openPharmacyMenu(page);
  return (await nav(page).locator('.shell-nav-sublink .shell-nav-label').allTextContents()).map(
    (t) => t.trim(),
  );
}
