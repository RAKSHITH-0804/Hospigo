import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { closeSessions, sharedSession, type DemoRole } from './helpers';
import { closeHqSessions, hqSession } from './hq-helpers';
import { layoutFindings } from './sweep';

/**
 * The dialog part of the UI sweep: opens real popups and checks that each has a title, a visible close or
 * cancel button, content inside the window (nothing cut off), that focus is inside it, and that Escape
 * closes it. Screenshots: set SWEEP_SHOTS_DIR (kept out of git). Run on the isolated stack like sweep.spec.ts.
 */
const SHOTS = process.env.SWEEP_SHOTS_DIR ? path.resolve(process.env.SWEEP_SHOTS_DIR) : '';
test.setTimeout(180_000);
test.afterAll(async () => {
  await closeSessions();
  await closeHqSessions();
});

type Case = { as: DemoRole | 'hq'; route: string; open: string; name: string };
const CASES: Case[] = [
  {
    as: 'superadmin',
    route: '/app/settings/payment-modes',
    open: 'Add payment mode',
    name: 'payment-mode',
  },
  {
    as: 'superadmin',
    route: '/app/settings/vitals-fields',
    open: 'Add vitals field',
    name: 'vitals-field',
  },
  {
    as: 'superadmin',
    route: '/app/settings/print-values',
    open: 'Add print value',
    name: 'print-value',
  },
  {
    as: 'superadmin',
    route: '/app/settings/bill-numbers',
    open: 'Change format',
    name: 'bill-format',
  },
  { as: 'superadmin', route: '/app/administration/staff', open: 'Add staff', name: 'add-staff' },
  { as: 'superadmin', route: '/app/administration/roles', open: 'Add role', name: 'add-role' },
  { as: 'superadmin', route: '/app/settings/tests', open: 'Edit', name: 'edit-test' },
  {
    as: 'pharmacyadmin',
    route: '/app/pharmacy?tab=medicines',
    open: 'Add a medicine',
    name: 'add-medicine',
  },
  {
    as: 'pharmacyadmin',
    route: '/app/pharmacy?tab=suppliers',
    open: 'Add a supplier',
    name: 'add-supplier',
  },
  {
    as: 'pharmacyadmin',
    route: '/app/pharmacy?tab=offers',
    open: 'Add an offer',
    name: 'add-offer',
  },
  {
    as: 'radioadmin',
    route: '/app/settings/radiology-scans',
    open: 'Add a scan',
    name: 'add-scan',
  },
  {
    as: 'radioadmin',
    route: '/app/settings/radiology-consumables',
    open: 'Add an item',
    name: 'add-consumable',
  },
];

async function pageFor(
  browser: import('@playwright/test').Browser,
  who: Case['as'],
): Promise<Page> {
  return who === 'hq' ? hqSession(browser, 'admin') : sharedSession(browser, who);
}

for (const c of CASES) {
  test(`dialog: ${c.name}`, async ({ browser }) => {
    const page = await pageFor(browser, c.as);
    for (const size of [
      { w: 1440, h: 900 },
      { w: 1024, h: 768 },
      { w: 768, h: 1024 },
      { w: 390, h: 844 },
      { w: 320, h: 640 },
    ]) {
      await page.setViewportSize({ width: size.w, height: size.h });
      await page.goto(c.route, { waitUntil: 'domcontentloaded' });
      await page.locator('h1').first().waitFor({ timeout: 60_000 });
      await page.waitForTimeout(800);
      const opener = page.getByRole('button', { name: c.open, exact: false }).first();
      test.skip(
        !(await opener.isVisible().catch(() => false)),
        `no "${c.open}" button on this page`,
      );
      await opener.click();
      const dialog = page.getByRole('dialog').first();
      await dialog.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(300);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `dialog-${c.name}-${size.w}.png`) });
      }
      const problems: string[] = [];
      const box = await dialog.boundingBox();
      if (!box) problems.push('the dialog has no size');
      else {
        if (
          box.x < -1 ||
          box.y < -1 ||
          box.x + box.width > size.w + 1 ||
          box.y + box.height > size.h + 1
        ) {
          problems.push(`the dialog does not fit the window (${JSON.stringify(box)})`);
        }
      }
      const title = await dialog
        .locator('h1,h2,h3')
        .first()
        .textContent()
        .catch(() => null);
      if (!title?.trim()) problems.push('no title');
      // a heading inside the window that says the same as its title
      const titleText = (title ?? '').trim().toLowerCase();
      const repeated = await dialog.evaluate((el, t) => {
        const body = el.querySelector('.modal-body');
        if (!body) return 0;
        return [
          ...body.querySelectorAll('h1,h2,h3,legend,p.type-label-strong,.section-heading'),
        ].filter(
          (h) =>
            (h.textContent ?? '').trim().toLowerCase() === t &&
            !h.closest('.visually-hidden') &&
            !h.classList.contains('visually-hidden'),
        ).length;
      }, titleText);
      if (repeated > 0) problems.push('a heading inside repeats the dialog title');
      const inside = await page.evaluate(
        () => !!document.activeElement?.closest('[role="dialog"]'),
      );
      if (!inside) problems.push('focus is not inside the dialog');
      const closers = dialog.getByRole('button', { name: /cancel|close/i });
      if ((await closers.count()) === 0) problems.push('no Cancel or Close button');
      // the content of the dialog: nothing wider than the dialog, buttons inside it
      const wide = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
      if (wide > 1) problems.push(`content is ${wide}px wider than the dialog`);
      const outside = await dialog.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [...el.querySelectorAll('button,input,select,textarea')]
          .filter((b) => {
            const q = b.getBoundingClientRect();
            return q.width > 0 && (q.right > r.right + 1 || q.left < r.left - 1);
          })
          .map((b) => b.textContent?.trim().slice(0, 30) || b.tagName);
      });
      if (outside.length) problems.push(`controls outside the dialog: ${outside.join(', ')}`);
      // a visible close or Cancel inside the screen (the dialog scrolls inside itself on a phone)
      const closeBox = await closers.first().boundingBox();
      if (!closeBox) problems.push('the Cancel or Close button is not visible');
      else if (closeBox.x < 0 || closeBox.x + closeBox.width > size.w + 1)
        problems.push('the Cancel or Close button is outside the window');
      if (size.w <= 768) {
        const small = await dialog.evaluate((el) =>
          [...el.querySelectorAll('button')]
            .filter(
              (b) =>
                b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().height < 39.5,
            )
            .map((b) => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 24)),
        );
        if (small.length) problems.push(`tap targets under 40px: ${small.join(', ')}`);
      }
      for (const f of await layoutFindings(page)) {
        if (['form-row', 'clipped-text', 'wider-than-window'].includes(f.rule))
          problems.push(`${f.rule}: ${f.detail}`);
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog'))
        .toHaveCount(0, { timeout: 5000 })
        .catch(() => {
          problems.push('Escape does not close the dialog');
        });
      expect(problems, `[${size.w}] ${problems.join('\n')}`).toEqual([]);
    }
  });
}
