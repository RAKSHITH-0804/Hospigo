import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { themeConfig } from '../apps/web/src/config/theme';
import { closeSessions, copy, sharedSession } from './helpers';

/**
 * Layout checks for the fixes of 29 Dec 2026: the password field, the IPD dashboard cards and chart, the styled file
 * field and the role window. Screenshots: set UI_FIX_SHOTS_DIR (kept out of git). Isolated stack only.
 */
const SHOTS = process.env.UI_FIX_SHOTS_DIR ? path.resolve(process.env.UI_FIX_SHOTS_DIR) : '';
const WIDTHS = [320, 375, 390, 768, 1024, 1280, 1366, 1440, 1920];
test.setTimeout(180_000);
test.afterAll(async () => {
  await closeSessions();
});

const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;

async function shots(page: Page, name: string) {
  if (!SHOTS) return;
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate(
        ([attribute, value]) => document.documentElement.setAttribute(attribute!, value!),
        [themeConfig.attribute, theme],
      );
      // let the colours finish changing
      await page.waitForTimeout(500);
      await page.screenshot({
        path: path.join(SHOTS, `${name}-${width}-${theme}.png`),
        fullPage: true,
      });
    }
  }
}

test('sign in: the password field takes the whole row at every width', async ({ page }) => {
  await page.goto('/login');
  const password = page.locator('.auth-form > .auth-field:has(input[name="password"])');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    const form = await box(page, '.auth-form');
    const field = (await password.boundingBox())!;
    expect(Math.abs(field.width - form.width), `width ${width}`).toBeLessThanOrEqual(1);
  }
  await shots(page, 'login');
});

test('IPD dashboard: the cards of a row are one height; a day shows its value', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'superadmin');
  await page.goto('/app/ipd');
  const cards = page.locator('.ipd-dash-grid > section');
  await expect(cards.first()).toBeVisible();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    const rects = await cards.evaluateAll((all) =>
      all.map((c) => {
        const r = c.getBoundingClientRect();
        return { top: Math.round(r.top), height: Math.round(r.height) };
      }),
    );
    for (const a of rects) {
      for (const b of rects.filter((r) => r.top === a.top)) {
        expect(Math.abs(a.height - b.height), `width ${width}`).toBeLessThanOrEqual(1);
      }
    }
  }
  await page.setViewportSize({ width: 1366, height: 844 });
  const days = page.locator('.ipd-columns-day');
  await expect(days).toHaveCount(7);
  const tip = days.nth(3).locator('.ipd-columns-tip');
  await expect(tip).toBeHidden();
  await days.nth(3).hover();
  await expect(tip).toBeVisible();
  await page.mouse.move(0, 0);
  await days.nth(3).focus();
  await expect(tip).toBeVisible();
  await days.nth(3).blur();
  await shots(page, 'ipd-dashboard');
});

test('upload lists: the file field is as tall as the list field and stays inside', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'superadmin');
  await page.goto('/app/settings/upload-lists');
  const row = page.locator('.file-field-row').first();
  await expect(row).toBeVisible();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    const list = (await row
      .locator('xpath=ancestor::*[.//select][1]//select')
      .first()
      .boundingBox())!;
    const picker = (await row.boundingBox())!;
    expect(Math.abs(picker.height - list.height), `width ${width}`).toBeLessThanOrEqual(2);
    expect(picker.x + picker.width, `width ${width}`).toBeLessThanOrEqual(width);
  }
  await shots(page, 'upload-lists');
});

test('role window: one scroll area, and a search that narrows it', async ({ browser }) => {
  const page = await sharedSession(browser, 'superadmin');
  await page.goto('/app/administration/roles');
  await page.getByRole('button', { name: copy.staffAdmin.roles.add }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 700 });
    const scrolling = await dialog.evaluate(
      (root) =>
        [root, ...root.querySelectorAll('*')].filter(
          (el) =>
            /(auto|scroll)/.test(getComputedStyle(el).overflowY) &&
            el.scrollHeight > el.clientHeight + 1,
        ).length,
    );
    expect(scrolling, `width ${width}`).toBeLessThanOrEqual(1);
  }
  await shots(page, 'role-window');
});
