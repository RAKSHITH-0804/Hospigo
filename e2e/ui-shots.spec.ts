import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { closeSessions, sharedSession } from './helpers';
import { closeHqSessions, hqSession } from './hq-helpers';

/**
 * Screenshot set for the UI refactor (not a pass or fail test). It only runs when UI_SHOTS_DIR is set,
 * for example:
 *
 *   $env:UI_SHOTS_DIR="docs/plans/ui-refactor-run1/before"; $env:E2E_BASE_URL="http://127.0.0.1:3101"
 *   npx playwright test e2e/ui-shots.spec.ts
 *
 * It takes the same eight pages at 1440, 1280, 768 and 390 wide, and checks that none scrolls sideways.
 * Demo data only (the isolated stack on hospigo_test).
 */
const OUT = process.env.UI_SHOTS_DIR ? path.resolve(process.env.UI_SHOTS_DIR) : '';
test.skip(!OUT, 'set UI_SHOTS_DIR to take the UI screenshots');
test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
  await closeSessions();
  await closeHqSessions();
});

const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '1280', width: 1280, height: 800 },
  { name: '768', width: 768, height: 1024 },
  { name: '390', width: 390, height: 844 },
];

async function shoot(page: Page, name: string, ready: () => Promise<void>): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await ready();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, `${name}-${size.name}.png`), fullPage: true });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (overflow > 1) {
      fs.appendFileSync(path.join(OUT, 'sideways.txt'), `${name} ${size.name}: ${overflow}px\n`);
    }
  }
}

let visitId = '';

test('prepare: a started consultation', async ({ browser }) => {
  const page = await sharedSession(browser, 'reception');
  const doctor = await sharedSession(browser, 'doctor');
  const stamp = Date.now();
  await page.goto('/app/patients/new');
  await page.getByLabel('Full name *').fill(`UI Shots ${stamp}`);
  await page.getByRole('button', { name: 'Age', exact: true }).click();
  await page.getByLabel('Age in years').fill('44');
  await page.getByLabel('Phone *').fill(`9${String(stamp).slice(-9)}`);
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.waitForURL(/\/app\/patients\/(?!new)[a-z0-9]+$/);
  await page.getByRole('link', { name: 'New visit' }).click();
  await page.getByRole('radio', { name: /Sunita Deshpande/ }).check();
  await page
    .getByRole('button', { name: /Take cash/ })
    .first()
    .click();
  await page.waitForURL(/\/receipt$/);
  visitId = page.url().split('/visits/')[1]!.split('/')[0]!;
  await doctor.goto(`/app/opd/visits/${visitId}/consult`);
  await doctor.getByRole('button', { name: 'Start consultation' }).click();
  await doctor.getByRole('button', { name: 'Save draft' }).waitFor();
});

test('login', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await shoot(page, 'login', async () => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  });
  await context.close();
});

test('HQ home and the hospital Modules tab', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await shoot(page, 'hq-home', async () => {
    await page.goto('/admin');
    await page.getByRole('heading', { level: 1 }).waitFor();
  });
  await page.goto('/admin');
  const href = await page.locator('a[href^="/admin/hospitals/"]').first().getAttribute('href');
  expect(href).toBeTruthy();
  await shoot(page, 'hq-modules', async () => {
    await page.goto(href!);
    await page.getByRole('tab', { name: /Modules/ }).click();
    await page.waitForTimeout(300);
  });
  await shoot(page, 'hq-branches', async () => {
    await page.goto(href!);
    await page.getByRole('tab', { name: /Branches/ }).click();
    await page.waitForTimeout(300);
  });
});

test('staff dashboard and settings', async ({ browser }) => {
  const page = await sharedSession(browser, 'superadmin');
  await shoot(page, 'dashboard', async () => {
    await page.goto('/app');
    await page.getByRole('heading', { level: 1 }).waitFor();
  });
  await shoot(page, 'settings', async () => {
    await page.goto('/app/settings');
    await page.getByRole('heading', { level: 1 }).waitFor();
  });
});

test('OPD queue and patient registration', async ({ browser }) => {
  const page = await sharedSession(browser, 'reception');
  await shoot(page, 'opd-queue', async () => {
    await page.goto('/app/opd');
    await page.getByRole('heading', { level: 1 }).waitFor();
  });
  await shoot(page, 'register', async () => {
    await page.goto('/app/patients/new');
    await page.getByLabel('Full name *').waitFor();
  });
});

test('consult page', async ({ browser }) => {
  const page = await sharedSession(browser, 'doctor');
  await shoot(page, 'consult', async () => {
    await page.goto(`/app/opd/visits/${visitId}/consult`);
    await page.getByRole('button', { name: 'Save draft' }).waitFor();
  });
});
