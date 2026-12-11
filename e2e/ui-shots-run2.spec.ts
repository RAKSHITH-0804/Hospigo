import fs from 'node:fs';
import path from 'node:path';
import { test, type Page } from '@playwright/test';
import { closeSessions, sharedSession } from './helpers';

/**
 * Screenshots for UI refactor run 2 (not a pass or fail test). Runs only when UI_SHOTS_DIR is set:
 *
 *   $env:UI_SHOTS_DIR="docs/plans/ui-refactor-run2/before"; $env:E2E_BASE_URL="http://127.0.0.1:3101"
 *   npx playwright test e2e/ui-shots-run2.spec.ts
 *
 * 1440 and 390 wide for every page, plus 768 for the queue and the consult page. Demo data only.
 */
const OUT = process.env.UI_SHOTS_DIR ? path.resolve(process.env.UI_SHOTS_DIR) : '';
test.skip(!OUT, 'set UI_SHOTS_DIR to take the UI screenshots');
test.describe.configure({ mode: 'serial' });
test.afterAll(closeSessions);

const SIZES = {
  1440: { width: 1440, height: 900 },
  768: { width: 768, height: 1024 },
  390: { width: 390, height: 844 },
};

async function shoot(
  page: Page,
  name: string,
  ready: () => Promise<void>,
  widths: Array<keyof typeof SIZES> = [1440, 390],
): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  for (const w of widths) {
    await page.setViewportSize(SIZES[w]);
    await ready();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, `${name}-${w}.png`), fullPage: true });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (overflow > 1) {
      fs.appendFileSync(path.join(OUT, 'sideways.txt'), `${name} ${w}: ${overflow}px\n`);
    }
  }
}

let patientUrl = '';
let visitId = '';

test('prepare: a patient with a paid visit that the doctor has started', async ({ browser }) => {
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
  patientUrl = page.url();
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

test('sign-in and password pages', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  for (const [name, url] of [
    ['login', '/login'],
    ['forgot-password', '/forgot-password'],
    ['reset-password', '/reset-password?token=sample'],
    ['activate', '/activate?token=sample'],
    ['patient-login', '/patient/login'],
  ] as const) {
    await shoot(page, name, async () => {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
    });
  }
  await context.close();
});

test('reception pages', async ({ browser }) => {
  const page = await sharedSession(browser, 'reception');
  const pages: Array<[string, string, Array<keyof typeof SIZES>?]> = [
    ['opd-queue', '/app/opd', [1440, 768, 390]],
    ['register', '/app/patients/new'],
    ['patients', '/app/patients'],
    ['patient-profile', patientUrl.replace(/^https?:\/\/[^/]+/, '')],
    ['new-visit', `${patientUrl.replace(/^https?:\/\/[^/]+/, '')}/visits/new`],
    ['tests-to-bill', '/app/opd/tests'],
    ['refunds', '/app/opd/refunds'],
    ['collections', '/app/opd/reports'],
    ['receipt', `/app/opd/visits/${visitId}/receipt`],
  ];
  for (const [name, url, widths] of pages) {
    await shoot(
      page,
      name,
      async () => {
        await page.goto(url);
        await page.waitForLoadState('networkidle');
      },
      widths,
    );
  }
});

test('doctor pages', async ({ browser }) => {
  const page = await sharedSession(browser, 'doctor');
  await shoot(
    page,
    'doctor-queue',
    async () => {
      await page.goto('/app/opd');
      await page.waitForLoadState('networkidle');
    },
    [1440, 768, 390],
  );
  await shoot(
    page,
    'consult',
    async () => {
      await page.goto(`/app/opd/visits/${visitId}/consult`);
      await page.getByRole('button', { name: 'Save draft' }).waitFor();
    },
    [1440, 768, 390],
  );
});
