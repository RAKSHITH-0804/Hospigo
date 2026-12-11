import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { copy } from './helpers';
import { closeHqSessions, hqSession } from './hq-helpers';

/**
 * Screen check of the HQ console at wide, laptop and phone widths (HQ Admin). Pictures go to
 * e2e/.output/hq-screens (never committed; fake demo data only). The automatic check is "no sideways
 * scrolling"; layout is judged by looking at some of the pictures.
 */
test.describe.configure({ mode: 'serial' });
test.afterAll(closeHqSessions);

const hq = copy.admin.hq;
const SIZES = [
  { name: '1920', width: 1920, height: 1080 },
  { name: '1366x768', width: 1366, height: 768 },
  { name: '390', width: 390, height: 844 },
];
const OUT = path.resolve(__dirname, '.output', 'hq-screens');

async function noSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${page.url()} must not scroll sideways`).toBeLessThanOrEqual(1);
}

let hospitalPath = '';

const STATIC_PAGES: Array<[string, string]> = [
  ['home', '/admin'],
  ['onboard', '/admin/onboard'],
  ['library', '/admin/library'],
  ['terminology', '/admin/terminology'],
  ['staff', '/admin/employees'],
  ['activity', '/admin/activity'],
];
const TABS: Array<[string, string]> = [
  ['overview', hq.tabOverview],
  ['branches', hq.tabBranches],
  ['modules', hq.tabModules],
  ['print', hq.tabPrint],
  ['superadmin', hq.tabSuperAdmin],
];

test('prepare: find a hospital', async ({ browser }) => {
  const page = await hqSession(browser, 'admin');
  await page.goto('/admin', { waitUntil: 'networkidle' });
  await page
    .getByRole('row', { name: /Lakeshore Hospital/ })
    .getByRole('link', { name: hq.open })
    .click();
  await page.waitForURL(/\/admin\/hospitals\//);
  hospitalPath = new URL(page.url()).pathname;
});

for (const size of SIZES) {
  for (const [name, url] of STATIC_PAGES) {
    test(`HQ ${name} at ${size.name}`, async ({ browser }) => {
      const page = await hqSession(browser, 'admin');
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto(url, { waitUntil: 'networkidle' });
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT, `${name}-${size.name}.png`), fullPage: true });
      await noSidewaysScroll(page);
    });
  }
  for (const [name, tab] of TABS) {
    test(`HQ hospital ${name} at ${size.name}`, async ({ browser }) => {
      const page = await hqSession(browser, 'admin');
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto(hospitalPath, { waitUntil: 'networkidle' });
      await page.getByRole('tab', { name: tab }).click();
      await page.waitForTimeout(600);
      await page.screenshot({
        path: path.join(OUT, `hospital-${name}-${size.name}.png`),
        fullPage: true,
      });
      await noSidewaysScroll(page);
    });
  }
}
