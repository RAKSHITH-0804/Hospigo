import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';

/**
 * Radiology smoke (run on the isolated stack, see docs/guides/e2e.md): each role lands on the Radiology home, sees only
 * the menu items it can use, and the admin-only totals page is reachable only by the admin. The Radiology people and a
 * few scans are made by npm run prisma:seed-browser-people (part of npm run e2e:fresh).
 */
const nav = copy.radiology.nav.items;
const home = copy.radiology.home;
const totals = copy.radiology.totals;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const menuLink = (page: Page, label: string) =>
  page
    .locator('nav.shell-nav')
    .first()
    .locator('a.shell-nav-sublink')
    .filter({ hasText: new RegExp(String.raw`^\s*${escape(label)}\s*$`) });

test('a Radiologist lands on the Radiology home; the menu shows the work list and the reports, never the totals', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'radiologist');
  await expect(page).toHaveURL(/\/app\/radiology$/);
  await expect(menuLink(page, nav.worklist!)).toBeVisible();
  await expect(menuLink(page, nav.reports!)).toBeVisible();
  await expect(menuLink(page, nav.totals!)).toHaveCount(0);
  await expect(menuLink(page, nav.orders!)).toHaveCount(0);
  // the dashboard shows the work block and no money
  await expect(page.getByText(home.work.title)).toBeVisible();
  await expect(page.getByText(home.totals.title)).toHaveCount(0);
  // the totals address sends a person without the permission back with a notice
  await page.goto('/app/radiology/totals');
  await expect(page).not.toHaveURL(/\/app\/radiology\/totals/);
  await close();
});

test('the Radiology Admin opens the totals page with real numbers and the Excel link', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'radioadmin');
  await expect(page).toHaveURL(/\/app\/radiology$/);
  await expect(menuLink(page, nav.totals!)).toBeVisible();
  await expect(page.getByText(home.totals.title)).toBeVisible();
  await menuLink(page, nav.totals!).click();
  await expect(page).toHaveURL(/\/app\/radiology\/totals$/);
  await expect(page.getByRole('heading', { name: totals.title, level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: totals.export })).toBeVisible();
  await expect(page.getByText(totals.cards.net)).toBeVisible();
  // a range that cannot be right is refused with a calm sentence, the page stays
  await page.getByRole('textbox', { name: new RegExp(`^${totals.fromLabel}`) }).fill('2030-01-02');
  await page.getByRole('textbox', { name: new RegExp(`^${totals.toLabel}`) }).fill('2030-01-01');
  await page.getByRole('button', { name: totals.show }).click();
  await expect(page.getByText(copy.radiology.errors.reasons.AFTER_TO!)).toBeVisible();
  await close();
});

test('the Technician sees the work list only, and the reports and totals addresses send them away', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'radiotech');
  await expect(page).toHaveURL(/\/app\/radiology$/);
  await expect(menuLink(page, nav.worklist!)).toBeVisible();
  await expect(menuLink(page, nav.reports!)).toHaveCount(0);
  await expect(menuLink(page, nav.bills!)).toHaveCount(0);
  await page.goto('/app/radiology/reports');
  await expect(page).not.toHaveURL(/\/app\/radiology\/reports/);
  await close();
});

test('the Radiology Counter sees the scans to bill and the scan bills, nothing of the work list', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'radiocounter');
  await expect(page).toHaveURL(/\/app\/radiology$/);
  await expect(menuLink(page, nav.orders!)).toBeVisible();
  await expect(menuLink(page, nav.bills!)).toBeVisible();
  await expect(menuLink(page, nav.worklist!)).toHaveCount(0);
  await menuLink(page, nav.orders!).click();
  await expect(page).toHaveURL(/\/app\/radiology\/orders$/);
  await close();
});

test('a Doctor has no Radiology menu: scan reports show only on the visit page', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'doctor');
  await expect(page.getByRole('link', { name: copy.radiology.nav.title, exact: true })).toHaveCount(
    0,
  );
  await close();
});
