import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { closeSessions, sharedSession, type DemoRole } from './helpers';
import { closeHqSessions, hqSession } from './hq-helpers';
import { layoutFindings } from './sweep';
import { SETTINGS_SECTIONS } from '../apps/web/src/config/settings-sections';

/**
 * The UI sweep: visits every route as a role that can open it at 1440x900 and 1024x768 and fails on
 * layout problems (see e2e/sweep.ts). Set SWEEP_SHOTS_DIR to also keep a screenshot of each page
 * (keep that folder out of git). Set SWEEP_ONLY to a text to run only the routes that contain it.
 * Runs on the isolated stack: E2E_BASE_URL=http://127.0.0.1:3101 npx playwright test e2e/sweep.spec.ts
 */
const SHOTS = process.env.SWEEP_SHOTS_DIR ? path.resolve(process.env.SWEEP_SHOTS_DIR) : '';
const ONLY = process.env.SWEEP_ONLY || '';
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '1024', width: 1024, height: 768 },
];

type Entry = { as: DemoRole | 'hq'; route: string; print?: boolean };

const settingsRoutes = SETTINGS_SECTIONS.map((s) => ({
  as: (s.id.startsWith('radiology-') ? 'radioadmin' : s.id.startsWith('pharmacy-') ? 'pharmacyadmin' : 'superadmin') as DemoRole,
  route: s.route,
}));

const ENTRIES: Entry[] = [
  ...settingsRoutes,
  { as: 'reception', route: '/app' },
  { as: 'reception', route: '/app/patients' },
  { as: 'reception', route: '/app/patients/new' },
  { as: 'reception', route: '/app/opd' },
  { as: 'reception', route: '/app/opd/reports' },
  { as: 'reception', route: '/app/opd/refunds' },
  { as: 'reception', route: '/app/opd/tests' },
  { as: 'reception', route: '/app/billing' },
  { as: 'reception', route: '/app/investigations' },
  { as: 'reception', route: '/app/profile' },
  { as: 'reception', route: '/app/activity' },
  { as: 'doctor', route: '/app' },
  { as: 'doctor', route: '/app/opd' },
  { as: 'superadmin', route: '/app' },
  { as: 'superadmin', route: '/app/activity' },
  { as: 'pharmacyadmin', route: '/app/pharmacy' },
  { as: 'pharmacyadmin', route: '/app/pharmacy?tab=inbox' },
  { as: 'pharmacyadmin', route: '/app/pharmacy/counter' },
  { as: 'pharmacyadmin', route: '/app/pharmacy/returns/new' },
  { as: 'radioadmin', route: '/app/radiology' },
  { as: 'radioadmin', route: '/app/radiology/worklist' },
  { as: 'radioadmin', route: '/app/radiology/reports' },
  { as: 'radioadmin', route: '/app/radiology/totals' },
  { as: 'radioadmin', route: '/app/investigations?tab=status' },
  { as: 'hq', route: '/admin' },
  { as: 'hq', route: '/admin/activity' },
  { as: 'hq', route: '/admin/employees' },
  { as: 'hq', route: '/admin/health' },
  { as: 'hq', route: '/admin/imports' },
  { as: 'hq', route: '/admin/library' },
  { as: 'hq', route: '/admin/modules' },
  { as: 'hq', route: '/admin/onboard' },
  { as: 'hq', route: '/admin/profile' },
  { as: 'hq', route: '/admin/staff' },
  { as: 'hq', route: '/admin/terminology' },
];

test.setTimeout(240_000);
test.afterAll(async () => {
  await closeSessions();
  await closeHqSessions();
});

async function pageFor(browser: import('@playwright/test').Browser, who: Entry['as']): Promise<Page> {
  return who === 'hq' ? hqSession(browser, 'admin') : sharedSession(browser, who);
}

const report: string[] = [];
for (const entry of ENTRIES.filter((e) => e.route.includes(ONLY))) {
  test(`${entry.as} ${entry.route}`, async ({ browser }) => {
    const page = await pageFor(browser, entry.as);
    const errors: string[] = [];
    const onConsole = (m: import('@playwright/test').ConsoleMessage) => {
      if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text());
    };
    page.on('console', onConsole);
    const problems: string[] = [];
    for (const size of SIZES) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto(entry.route, { waitUntil: 'domcontentloaded' });
      if (!entry.print) await page.locator('h1').first().waitFor({ timeout: 60_000 }).catch(() => undefined);
      await page.waitForTimeout(900); // the bell polls all the time, so the network is never idle
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        const name = `${entry.as}${entry.route.replace(/[^a-z0-9]+/gi, '_')}-${size.name}.png`;
        await page.screenshot({ path: path.join(SHOTS, name), fullPage: true });
      }
      for (const f of await layoutFindings(page, { print: entry.print })) {
        problems.push(`[${size.name}] ${f.rule}: ${f.detail}`);
      }
    }
    page.off('console', onConsole);
    for (const e of errors) problems.push(`console: ${e.slice(0, 140)}`);
    const unique = [...new Set(problems)];
    if (unique.length) report.push(`${entry.as} ${entry.route}\n  ${unique.join('\n  ')}`);
    expect(unique, unique.join('\n')).toEqual([]);
  });
}
