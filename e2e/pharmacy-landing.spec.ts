import { expect, test } from '@playwright/test';
import { copy, signedIn } from './helpers';

/**
 * Pharmacy P1-0: where sign-in lands, the Pharmacy sidebar rule, and the landing page leaving no
 * entry in the browser history (Back must never return to /app/landing or loop).
 */
const home = copy.pharmacy.home;
const pharmacyLink = (page: import('@playwright/test').Page) =>
  page.getByRole('link', { name: copy.nav.pharmacy, exact: true });

test('a Pharmacist (only pharmacy permissions) lands on the Pharmacy home', async ({ browser }) => {
  const { page, close } = await signedIn(browser, 'pharmacist');
  await expect(page).toHaveURL(/\/app\/pharmacy$/);
  await expect(page.getByRole('heading', { name: home.title })).toBeVisible();
  // since P1-1 a Pharmacist (masters.read) sees the Medicines tab instead of the empty state
  await expect(page.getByRole('tab', { name: copy.pharmacy.tabs.medicines })).toBeVisible();
  await expect(pharmacyLink(page).first()).toBeVisible();
  // the menu holds Pharmacy and nothing of OPD or patients (a module entry needs a permission of it)
  await expect(page.getByRole('link', { name: copy.nav.patients, exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: copy.nav.opdQueue, exact: true })).toHaveCount(0);
  await close();
});

test('the landing page replaces its history entry: Back never returns to /app/landing', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'pharmacist');
  // history now: ... /app/pharmacy ; go to the dashboard, then open the landing address itself
  await page.goto('/app');
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/app/landing');
  await expect(page).toHaveURL(/\/app\/pharmacy$/);
  await page.goBack();
  // Back goes to the page before the landing address (the dashboard), not to the landing page
  await expect(page).toHaveURL(/\/app$/);
  // Forward goes to the Pharmacy home, not to the landing page either
  await page.goForward();
  await expect(page).toHaveURL(/\/app\/pharmacy$/);
  // one more Back: the sign-in entry (the Pharmacy home), still never the landing page
  await page.goBack();
  await expect(page).toHaveURL(/\/app$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/pharmacy$/);
  expect(page.url()).not.toMatch(/\/app\/landing/);
  await close();
});

test('sign-in itself leaves no landing entry: Back from the home never shows /app/landing', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'pharmacyadmin');
  await expect(page).toHaveURL(/\/app\/pharmacy$/);
  await page.goBack();
  // the sign-in page entry was REPLACED by the landing and the Pharmacy home, so Back leaves the
  // application (the page before sign-in); it does not show the landing page and does not loop
  await expect(page).not.toHaveURL(/\/app/, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(page.url()).not.toMatch(/\/app\/landing/);
  expect(page.url()).not.toMatch(/\/app\/pharmacy/);
  await close();
});

test('a receptionist lands on the dashboard and does not see Pharmacy', async ({ browser }) => {
  const { page, close } = await signedIn(browser, 'reception');
  await expect(page).toHaveURL(/\/app$/);
  await expect(pharmacyLink(page)).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: copy.nav.opdQueue, exact: true }).first(),
  ).toBeVisible();
  // typing the address is refused kindly: back to the dashboard with a notice, no Pharmacy page
  await page.goto('/app/pharmacy');
  await expect(page).toHaveURL(/\/app(\?|$)/);
  await expect(page.getByRole('heading', { name: home.title })).toHaveCount(0);
  await close();
});

test('the Super Admin keeps the dashboard and sees Pharmacy (all codes, module on)', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'superadmin');
  await expect(page).toHaveURL(/\/app$/);
  await expect(pharmacyLink(page).first()).toBeVisible();
  await expect(
    page.getByRole('link', { name: copy.nav.opdQueue, exact: true }).first(),
  ).toBeVisible();
  await pharmacyLink(page).first().click();
  await expect(page).toHaveURL(/\/app\/pharmacy$/);
  await expect(page.getByRole('heading', { name: home.title })).toBeVisible();
  await close();
});
