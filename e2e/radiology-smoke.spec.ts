import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';

/**
 * Radiology smoke (run on the isolated stack, see docs/guides/e2e.md): each Radiology role lands on its first working page (the Work list), sees only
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
    .locator('a.shell-nav-sublink, a.shell-nav-link')
    .filter({ hasText: new RegExp(String.raw`^\s*${escape(label)}\s*$`) });

test('a Radiologist lands on the Radiology home; the menu shows the work list and the reports, never the totals', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'radiologist');
  // a Radiology-only person lands on the first working page (the Work list), not on the overview
  await expect(page).toHaveURL(/\/app\/radiology\/worklist$/);
  await page.goto('/app/radiology');
  await expect(menuLink(page, nav.worklist!)).toBeVisible();
  await expect(menuLink(page, nav.reports!)).toBeVisible();
  await expect(menuLink(page, nav.totals!)).toHaveCount(0);
  // billing is on the Investigations page, not in the Radiology menu
  await expect(page.getByRole('link', { name: copy.investigations.nav.title })).toHaveCount(0);
  // the dashboard shows the work block and no money
  await expect(page.getByText(home.work.reportedToday, { exact: true })).toBeVisible();
  await expect(page.getByText(home.totals.title, { exact: true })).toHaveCount(0);
  // the totals address sends a person without the permission back with a notice
  await page.goto('/app/radiology/totals');
  await expect(page).not.toHaveURL(/\/app\/radiology\/totals/);
  await close();
});

test('the Radiology Admin opens the totals page with real numbers and the Excel link', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'radioadmin');
  await expect(page).toHaveURL(/\/app\/radiology\/worklist$/);
  await page.goto('/app/radiology');
  await expect(menuLink(page, nav.totals!)).toBeVisible();
  await expect(page.getByText(home.totals.title, { exact: true })).toBeVisible();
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

test('the Technician sees the work list and the reports (uploads the file), never the totals', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'radiotech');
  await expect(page).toHaveURL(/\/app\/radiology\/worklist$/);
  await expect(menuLink(page, nav.worklist!)).toBeVisible();
  await expect(menuLink(page, nav.reports!)).toBeVisible();
  await expect(menuLink(page, nav.totals!)).toHaveCount(0);
  await page.goto('/app/radiology/totals');
  await expect(page).not.toHaveURL(/\/app\/radiology\/totals/);
  await close();
});

test('the reception has Investigations (tests to bill and receipts) and no Radiology menu', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'reception');
  const entry = page.getByRole('link', { name: copy.investigations.nav.title, exact: true });
  await expect(entry).toBeVisible();
  await expect(page.getByRole('link', { name: copy.radiology.nav.title, exact: true })).toHaveCount(
    0,
  );
  await entry.click();
  await expect(page).toHaveURL(/\/app\/investigations$/);
  // the page's own tab (the sidebar lists the same pages under Investigations)
  const receipts = page
    .getByRole('main')
    .getByRole('link', { name: copy.investigations.tabs.receipts, exact: true });
  await expect(receipts).toBeVisible();
  await receipts.click();
  await expect(page).toHaveURL(/tab=receipts/);
  // the old Tests to bill address still works
  await page.goto('/app/opd/tests');
  await expect(page).toHaveURL(/\/app\/investigations$/);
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
