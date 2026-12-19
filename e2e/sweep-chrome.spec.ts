import { expect, test } from '@playwright/test';
import { closeSessions, sharedSession } from './helpers';

/**
 * The UI sweep, part 4: the parts of the shell that only show after a click, at tablet and phone widths:
 * the menu drawer (close button, closes after a choice), the icon rail (tooltips on hover and focus only,
 * never stuck), and the top bar menus and the notification panel (inside the screen).
 * Runs on the isolated stack: E2E_BASE_URL=http://127.0.0.1:3101 npx playwright test e2e/sweep-chrome.spec.ts
 */
test.setTimeout(120_000);
test.afterAll(async () => {
  await closeSessions();
});

const PHONES = [
  { w: 390, h: 844 },
  { w: 320, h: 640 },
];

for (const size of PHONES) {
  test(`drawer at ${size.w}: opens, has a visible close, closes after a choice`, async ({
    browser,
  }) => {
    const page = await sharedSession(browser, 'reception');
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await page.locator('h1').first().waitFor();
    await expect(page.getByTestId('shell-sidebar')).toBeHidden();
    await page.getByRole('button', { name: 'Open menu' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(500); // the panel slides in
    const close = dialog.getByRole('button', { name: 'Close menu' }).first();
    const box = await close.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= size.w && box.y >= 0).toBeTruthy();
    expect(box!.height).toBeGreaterThanOrEqual(39);
    // nothing in the drawer is wider than the screen
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(wide).toBe(false);
    await dialog.getByRole('link', { name: 'Patients' }).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/patients/);
    // and the close button closes it too, and Escape
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close menu' }).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}

test('rail at 768: icons only, tooltip on hover and focus, never stuck; full sidebar at 1024', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/app', { waitUntil: 'domcontentloaded' });
  await page.locator('h1').first().waitFor();
  const side = page.getByTestId('shell-sidebar');
  await expect(side).toBeVisible();
  await expect.poll(async () => (await side.boundingBox())!.width).toBeLessThan(100);
  const railWidth = (await side.boundingBox())!.width;
  expect(railWidth).toBeLessThan(100);
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden();
  const link = side.getByRole('link', { name: 'Patients' });
  await link.hover();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.mouse.move(600, 500);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await link.focus();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.mouse.click(600, 500);
  await page.locator('body').click({ position: { x: 600, y: 500 } });
  await link.blur();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(400);
  expect((await side.boundingBox())!.width).toBeGreaterThan(200);
});

for (const size of [{ w: 768, h: 1024 }, ...PHONES]) {
  test(`top bar menus and the bell panel stay inside the screen at ${size.w}`, async ({
    browser,
  }) => {
    const page = await sharedSession(browser, 'superadmin');
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await page.locator('h1').first().waitFor();
    const inside = async (what: string) => {
      const b = await page.evaluate(() => {
        const els = [
          ...document.querySelectorAll(
            '.shell-user-menu-panel,.shell-branch-switcher-panel,.notification-panel',
          ),
        ].filter((e) => (e as HTMLElement).getBoundingClientRect().width > 0);
        const r = els[0]?.getBoundingClientRect();
        return r ? { l: r.left, r: r.right, t: r.top, b: r.bottom } : null;
      });
      expect(b, `${what} is open`).not.toBeNull();
      expect(b!.l, `${what} left`).toBeGreaterThanOrEqual(-1);
      expect(b!.r, `${what} right`).toBeLessThanOrEqual(size.w + 1);
      expect(b!.b, `${what} bottom`).toBeLessThanOrEqual(size.h + 1);
    };
    await page.getByRole('button', { name: 'Account menu' }).click();
    await inside('account menu');
    await page.keyboard.press('Escape');
    const branch = page.getByRole('button', { name: 'Switch branch' });
    if (await branch.isVisible().catch(() => false)) {
      await branch.click();
      await inside('branch switcher');
      await page.keyboard.press('Escape');
    }
    await page.locator('.approvals-bell').first().click();
    await inside('notification panel');
  });
}

for (const size of PHONES) {
  test(`the Print menu of a patient opens inside the screen at ${size.w}`, async ({ browser }) => {
    const page = await sharedSession(browser, 'reception');
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.goto('/app/patients', { waitUntil: 'domcontentloaded' });
    await page.locator('h1').first().waitFor();
    const link = page.locator('a[href^="/app/patients/"]').filter({ hasNotText: /register/i });
    await expect
      .poll(async () =>
        (await link.evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))).find((h) =>
          /^\/app\/patients\/[a-z0-9]{12,}$/i.test(h),
        ),
      )
      .toBeTruthy();
    const href = (await link.evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))).find(
      (h) => /^\/app\/patients\/[a-z0-9]{12,}$/i.test(h),
    )!;
    await page.goto(href, { waitUntil: 'domcontentloaded' });
    await page.locator('h1').first().waitFor();
    await page.getByRole('button', { name: /Print/ }).first().click();
    const box = await page.getByRole('menu').first().boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(size.w + 1);
    expect(box!.y + box!.height).toBeLessThanOrEqual(size.h + 1);
  });
}
