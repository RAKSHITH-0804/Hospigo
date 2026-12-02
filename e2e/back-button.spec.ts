import { expect, test } from '@playwright/test';
import { closeSessions, copy, sharedSession, signedIn } from './helpers';
import { closeHqSessions, hqSession } from './hq-helpers';

/**
 * The shared Back button (UI refactor run 2): it returns to the last page opened inside the app, goes
 * to the parent page when there is none, still asks about unsaved changes, and after Sign out the
 * browser's Back never shows a signed-in page.
 */
test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
  await closeSessions();
  await closeHqSessions();
});

test('open page A, then B, press Back: land on A', async ({ browser }) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('shell-back')).toHaveCount(0); // the home page has none
  await page.getByRole('link', { name: copy.nav.patients, exact: true }).first().click();
  await expect(page).toHaveURL(/\/app\/patients$/);
  await page.locator('a[href="/app/patients/new"]').first().click();
  await expect(page).toHaveURL(/\/app\/patients\/new$/);
  await page.getByTestId('shell-back').click();
  await expect(page).toHaveURL(/\/app\/patients$/);
  // one more Back goes to the page before it, not back to the form
  await page.getByTestId('shell-back').click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByTestId('shell-back')).toHaveCount(0);
});

test('open B directly, press Back: land on its parent page', async ({ browser }) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app/patients/new', { waitUntil: 'networkidle' });
  await page.getByTestId('shell-back').click();
  await expect(page).toHaveURL(/\/app\/patients$/);
});

test('Back is a keyboard-operable button with the label Back', async ({ browser }) => {
  const page = await sharedSession(browser, 'reception');
  await page.goto('/app/patients/new', { waitUntil: 'networkidle' });
  const back = page.getByRole('button', { name: copy.back });
  await back.focus();
  await expect(back).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app\/patients$/);
});

test('HQ: the Modules unsaved-changes question still comes first', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await page.goto('/admin', { waitUntil: 'networkidle' });
  const href = await page.locator('a[href^="/admin/hospitals/"]').first().getAttribute('href');
  await page.goto(`${href}?tab=modules`, { waitUntil: 'networkidle' });
  // a change that is not saved
  const sw = page.getByRole('switch', { name: /Outpatient, whole hospital/ });
  const before = await sw.getAttribute('aria-checked');
  if (before === 'true') {
    await sw.click();
    await page.getByRole('button', { name: copy.hqUi.matrix.confirmOff }).click();
  } else {
    await sw.click();
  }
  await page.getByTestId('shell-back').click();
  await expect(page.getByRole('dialog', { name: copy.hqUi.unsaved.title })).toBeVisible();
  await page.getByRole('button', { name: copy.hqUi.unsaved.stay }).click();
  await expect(page).toHaveURL(/tab=modules/);
  await page.getByRole('button', { name: copy.hqUi.matrix.discard }).click();
  await page.getByTestId('shell-back').click();
  await expect(page).toHaveURL(/\/admin$/);
});

test('signed-in pages are not cached, and Back after Sign out never shows one', async ({
  browser,
}) => {
  const { page, close } = await signedIn(browser, 'reception');
  const response = await page.request.get('/app/patients');
  expect(response.headers()['cache-control'] ?? '').toMatch(/no-store/);
  await page.goto('/app/patients', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: copy.shell.userMenuAria }).click();
  await page.getByRole('menuitem', { name: copy.signOut }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 30_000 });
  await page.goBack();
  // the signed-in page is not shown from the cache: the person is asked to sign in again
  await expect(page).toHaveURL(/\/login/, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: copy.auth.signIn, exact: true })).toBeVisible();
  await close();
});
