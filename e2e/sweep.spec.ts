import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { closeSessions, sharedSession, type DemoRole } from './helpers';
import { closeHqSessions, hqSession } from './hq-helpers';
import { layoutFindings } from './sweep';
import { makeScansInAllStatuses } from './sweep-seed';
import { personNameFor, runTail } from './realistic';
import { SETTINGS_SECTIONS } from '../apps/web/src/config/settings-sections';

/**
 * The UI sweep: visits every route as a role that can open it at 1440x900, 1024x768, 768x1024, 390x844 and 320x640 and fails on
 * layout problems (see e2e/sweep.ts). Every route is then checked for anything wider than the window at
 * 320, 375, 390, 768, 1024, 1280, 1440 and 1920, in the light and the dark theme. Set SWEEP_SHOTS_DIR to also keep a screenshot of each page
 * (keep that folder out of git). Set SWEEP_ONLY to a text to run only the routes that contain it.
 * Runs on the isolated stack: E2E_BASE_URL=http://127.0.0.1:3101 npx playwright test e2e/sweep.spec.ts
 */
const SHOTS = process.env.SWEEP_SHOTS_DIR ? path.resolve(process.env.SWEEP_SHOTS_DIR) : '';
const ONLY = process.env.SWEEP_ONLY || '';
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '1024', width: 1024, height: 768 },
  { name: '768', width: 768, height: 1024 },
  { name: '390', width: 390, height: 844 },
  { name: '320', width: 320, height: 640 },
];

const WIDTHS = [320, 375, 390, 768, 1024, 1280, 1440, 1920];
const THEMES = ['light', 'dark'];

/** Anything that reaches past the window. The shell clips sideways overflow, so scrollWidth alone would miss it. */
async function tooWide(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth - vw > 1) {
      out.push(`page is ${document.documentElement.scrollWidth - vw}px wider than the window`);
    }
    for (const el of document.querySelectorAll('body *')) {
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2 || box.right <= vw + 1) continue;
      // read by screen readers only, or inside a box that is allowed to scroll (paper previews)
      if (el.closest('.visually-hidden, .sr-only, [aria-hidden="true"], thead')) continue;
      let parent = el.parentElement;
      while (parent && !/auto|scroll/.test(getComputedStyle(parent).overflowX)) {
        parent = parent.parentElement;
      }
      if (parent && parent !== document.documentElement && parent !== document.body) {
        if (!parent.matches('.shell-main')) continue;
      }
      out.push(
        `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ends at ${Math.round(box.right)}`,
      );
      if (out.length > 4) break;
    }
    return out;
  });
}

type Entry = {
  as: DemoRole | 'hq' | 'anon';
  route: string;
  print?: boolean;
  /** A tab to open on the page before it is checked. */
  tab?: string;
};

/** Ids found on the real pages by the first test (a patient, a visit, a hospital, a template). */
const FOUND_FILE = path.resolve(__dirname, '.output', 'sweep-found.json');
// kept in a file: after a failed test Playwright starts a new worker and the variables are gone
const found: Record<string, string> = fs.existsSync(FOUND_FILE)
  ? (JSON.parse(fs.readFileSync(FOUND_FILE, 'utf8')) as Record<string, string>)
  : {};

const settingsRoutes = SETTINGS_SECTIONS.map((s) => ({
  as: (s.id.startsWith('radiology-')
    ? 'radioadmin'
    : s.id.startsWith('pharmacy-')
      ? 'pharmacyadmin'
      : 'superadmin') as DemoRole,
  route: s.route,
}));

const PHARMACY_TABS = [
  'medicines',
  'suppliers',
  'stock',
  'opening',
  'orders',
  'transfers',
  'changes',
  'bills',
  'returns',
  'customers',
  'offers',
  'dues',
];
const HQ_TABS = [
  'Branches',
  'Modules',
  'Print design and logo',
  'Terminology',
  'Data upload',
  'Users',
];

const ENTRIES: Entry[] = [
  ...PHARMACY_TABS.map((t): Entry => ({ as: 'pharmacyadmin', route: `/app/pharmacy?tab=${t}` })),
  ...HQ_TABS.map((t): Entry => ({ as: 'hq', route: '/admin/hospitals/{hospital}', tab: t })),
  { as: 'reception', route: '/app/investigations?tab=receipts' },
  { as: 'radioadmin', route: '/app/investigations?tab=receipts' },
  { as: 'radioadmin', route: '/app/radiology/reports?tab=reported' },
  { as: 'nurse', route: '/app/opd' },
  { as: 'branchadmin', route: '/app' },
  { as: 'branchadmin', route: '/app/administration/staff' },
  { as: 'branchadmin', route: '/app/radiology' },
  { as: 'pharmacist', route: '/app/pharmacy' },
  { as: 'radiologist', route: '/app/radiology/reports' },
  { as: 'radiotech', route: '/app/radiology/worklist' },
  { as: 'reception', route: '/app/patients/{patient}' },
  { as: 'reception', route: '/app/patients/{patient}/edit' },
  { as: 'reception', route: '/app/patients/{patient}/visits/new' },
  { as: 'nurse', route: '/app/opd/visits/{visit}/vitals' },
  { as: 'reception', route: '/app/opd/visits/{visit}/tests' },
  { as: 'doctor', route: '/app/opd/visits/{visit}/consult' },
  { as: 'reception', route: '/print/opd/visits/{visit}/receipt', print: true },
  { as: 'reception', route: '/print/opd/visits/{visit}/prescription', print: true },
  { as: 'reception', route: '/print/opd/visits/{visit}/report', print: true },
  { as: 'reception', route: '/print/patients/{patient}/card', print: true },
  { as: 'hq', route: '/admin/hospitals/{hospital}' },
  { as: 'hq', route: '/admin/library/{template}' },
  ...settingsRoutes,
  // Inpatient (IPD setup is one of the Settings routes above)
  { as: 'superadmin', route: '/app/ipd' },
  { as: 'superadmin', route: '/app/ipd/beds' },
  { as: 'superadmin', route: '/app/ipd/admissions' },
  { as: 'superadmin', route: '/app/ipd/admissions/new' },
  { as: 'superadmin', route: '/app/ipd/admissions/{admission}' },
  { as: 'superadmin', route: '/print/ipd/admissions/{admission}/slip', print: true },
  { as: 'superadmin', route: '/app/ipd/refunds' },
  { as: 'superadmin', route: '/app/ipd/reports' },
  { as: 'superadmin', route: '/app/ipd/tally' },
  { as: 'superadmin', route: '/print/ipd/admissions/{admission}/money', print: true },
  { as: 'superadmin', route: '/app/billing/bills' },
  { as: 'superadmin', route: '/app/billing/dues' },
  { as: 'superadmin', route: '/app/settings' },
  { as: 'superadmin', route: '/app/print/card-test', print: true },
  { as: 'anon', route: '/login' },
  { as: 'anon', route: '/forgot-password' },
  { as: 'anon', route: '/reset-password' },
  { as: 'anon', route: '/activate' },
  { as: 'anon', route: '/patient' },
  { as: 'anon', route: '/patient/login' },
  { as: 'anon', route: '/no-such-page' },
  { as: 'reception', route: '/app' },
  { as: 'reception', route: '/app/patients' },
  { as: 'reception', route: '/app/patients/new' },
  { as: 'reception', route: '/app/opd' },
  { as: 'reception', route: '/app/billing/collection' },
  { as: 'reception', route: '/app/billing/refunds' },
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

async function pageFor(
  browser: import('@playwright/test').Browser,
  who: Entry['as'],
): Promise<Page> {
  if (who === 'anon') return (await browser.newContext()).newPage();
  return who === 'hq' ? hqSession(browser, 'admin') : sharedSession(browser, who);
}

/** A patient with a paid visit, so the visit pages have something to show (made once; it stays on the test database). */
test('prepare: a patient with a paid visit', async ({ browser }) => {
  const rec = await sharedSession(browser, 'reception');
  const tail = runTail();
  await rec.goto('/app/patients/new');
  await rec.getByLabel('Full name *').fill(personNameFor(`sweep${tail}`));
  await rec.getByTestId('patient-age').fill('44');
  await rec.getByLabel('Phone *').fill(`9${String(Date.now()).slice(-9)}`);
  await rec.getByRole('button', { name: 'Register', exact: true }).click();
  await rec.waitForURL(/\/app\/patients\/(?!new)[a-z0-9]+$/);
  await rec.getByRole('link', { name: 'New visit' }).click();
  await rec.getByRole('radio', { name: /Sunita Deshpande/ }).check();
  await rec
    .getByRole('button', { name: /Take cash/ })
    .first()
    .click();
  await rec.getByText(/Visit created/).waitFor({ timeout: 60_000 });
});

test('prepare: scans in every status', async () => {
  await makeScansInAllStatuses();
});

test('find the ids of a patient, a visit, a hospital and a template', async ({ browser }) => {
  const rec = await sharedSession(browser, 'reception');
  await rec.goto('/app/opd', { waitUntil: 'domcontentloaded' });
  // the newest visit of the queue (the one made above)
  const queue = await rec.evaluate(async () => {
    const res = await fetch('/api/staff/opd/queue');
    return res.ok ? ((await res.json()) as { items?: { visitId?: string; id?: string }[] }) : null;
  });
  const first = queue?.items?.[0];
  if (first) found.visit = first.visitId ?? first.id ?? '';
  await rec.goto('/app/patients', { waitUntil: 'domcontentloaded' });
  const patient = await rec
    .locator('a[href^="/app/patients/"]')
    .evaluateAll((as) =>
      as
        .map((a) => a.getAttribute('href') ?? '')
        .find((h) => /^\/app\/patients\/[a-z0-9]+$/i.test(h) && !h.endsWith('/new')),
    );
  if (patient) found.patient = patient.split('/').pop()!;
  if (found.patient) {
    await rec.goto(`/app/patients/${found.patient}`, { waitUntil: 'domcontentloaded' });
    await rec.waitForTimeout(1500);
    const visit = found.visit
      ? found.visit
      : await rec.locator('a[href*="/visits/"]').evaluateAll((as) =>
          as
            .map((a) => a.getAttribute('href') ?? '')
            .map((h) => /\/visits\/([a-z0-9]+)/i.exec(h)?.[1])
            .find((v) => v && v !== 'new'),
        );
    if (visit) {
      found.visit = visit;
      const doctor = await sharedSession(browser, 'doctor');
      await doctor.goto(`/app/opd/visits/${visit}/consult`);
      const start = doctor.getByRole('button', { name: 'Start consultation' });
      if (await start.isVisible({ timeout: 20_000 }).catch(() => false)) await start.click();
      await doctor
        .getByRole('button', { name: 'Save draft' })
        .waitFor({ timeout: 30_000 })
        .catch(() => undefined);
    }
  }
  const hq = await hqSession(browser, 'admin');
  await hq.goto('/admin', { waitUntil: 'domcontentloaded' });
  await hq.waitForTimeout(1500);
  const hospital = await hq.locator('a[href^="/admin/hospitals/"]').evaluateAll((as) =>
    as
      .map((a) => a.getAttribute('href') ?? '')
      .map((h) => /hospitals\/([a-z0-9]+)/i.exec(h)?.[1])
      .find(Boolean),
  );
  if (hospital) found.hospital = hospital;
  await hq.goto('/admin/library', { waitUntil: 'domcontentloaded' });
  // the first library template; an empty library gets the designed samples (the page's own button)
  const template = await hq.evaluate(async () => {
    const first = async () => {
      const res = await fetch('/api/staff/indigo/library');
      return res.ok
        ? (((await res.json()) as { templates: { id: string }[] }).templates[0]?.id ?? '')
        : '';
    };
    const id = await first();
    if (id) return id;
    await fetch('/api/staff/indigo/library/samples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    return first();
  });
  expect(template, 'a library template').not.toBe('');
  found.template = template;
  // an admission for the patient file and the prints: the first one there is, else one with no bed
  const admin = await sharedSession(browser, 'superadmin');
  await admin.goto('/app/ipd/admissions', { waitUntil: 'domcontentloaded' });
  const admission = await admin.evaluate(async (patientId) => {
    const read = async <T>(url: string): Promise<T | null> => {
      const res = await fetch(url);
      return res.ok ? ((await res.json()) as T) : null;
    };
    const list = await read<{ items: { id: string }[] }>('/api/staff/ipd/admissions?status=all');
    if (list?.items[0]) return { id: list.items[0].id, why: '' };
    const doctors = await read<{ items: { id: string }[] }>('/api/staff/ipd/doctors');
    // a write carries the branch the page was rendered for (the stale-tab guard)
    const session = await read<{ activeBranchId: string }>('/api/auth/active-branch');
    const res = await fetch('/api/staff/ipd/admissions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hospigo-branch': session?.activeBranchId ?? '',
      },
      body: JSON.stringify({
        patientId,
        source: 'OPD',
        consultantId: doctors?.items[0]?.id ?? '',
        reason: 'Observation',
        mlc: false,
        insured: false,
        idempotencyKey: `sweep-${patientId}`,
      }),
    });
    const text = await res.text();
    return res.ok
      ? { id: (JSON.parse(text) as { id: string }).id, why: '' }
      : { id: '', why: `${res.status} ${text.slice(0, 300)}` };
  }, found.patient);
  expect(admission.id, `an admission (${admission.why})`).not.toBe('');
  found.admission = admission.id;
  fs.mkdirSync(path.dirname(FOUND_FILE), { recursive: true });
  fs.writeFileSync(FOUND_FILE, JSON.stringify(found));
});

const report: string[] = [];
for (const entry of ENTRIES.filter((e) => e.route.includes(ONLY))) {
  test(`${entry.as} ${entry.route}${entry.tab ? ` [${entry.tab}]` : ''}`, async ({ browser }) => {
    const route = entry.route.replace(/\{(\w+)\}/g, (_, k: string) => found[k] ?? '');
    test.skip(
      route.includes('//') || (route.endsWith('/') && entry.route.includes('{')),
      'no such record on this database',
    );
    const page = await pageFor(browser, entry.as);
    const errors: string[] = [];
    const onConsole = (m: import('@playwright/test').ConsoleMessage) => {
      if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()))
        errors.push(m.text());
    };
    page.on('console', onConsole);
    const problems: string[] = [];
    for (const size of SIZES) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      if (!entry.print)
        await page
          .locator('h1')
          .first()
          .waitFor({ timeout: 60_000 })
          .catch(() => undefined);
      if (entry.tab) {
        await page.getByRole('tab', { name: entry.tab }).click();
        await page.waitForTimeout(500);
      }
      await page.waitForTimeout(900); // the bell polls all the time, so the network is never idle
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        const tabPart = entry.tab ? `_tab_${entry.tab.replace(/[^a-z0-9]+/gi, '_')}` : '';
        const name = `${entry.as}${route.replace(/[^a-z0-9]+/gi, '_')}${tabPart}-${size.name}.png`;
        // the shell scrolls inside its main area, so the window is made as tall as the page for the picture
        const tall = await page.evaluate(() => {
          const m = document.querySelector('.shell-main');
          return m ? m.scrollHeight + (m.getBoundingClientRect().top || 0) : 0;
        });
        if (tall > size.height)
          await page.setViewportSize({ width: size.width, height: Math.min(tall + 8, 2200) });
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(SHOTS, name), fullPage: true });
        if (tall > size.height) {
          await page.setViewportSize({ width: size.width, height: size.height });
          await page.waitForTimeout(250);
        }
      }
      for (const f of await layoutFindings(page, { print: entry.print })) {
        problems.push(`[${size.name}] ${f.rule}: ${f.detail}`);
      }
    }
    // every width in both themes: the page is loaded once and resized
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    for (const theme of THEMES) {
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        await page.waitForTimeout(150);
        for (const f of await tooWide(page)) problems.push(`[${width} ${theme}] too-wide: ${f}`);
      }
    }
    page.off('console', onConsole);
    for (const e of errors) problems.push(`console: ${e.slice(0, 140)}`);
    const unique = [...new Set(problems)];
    if (unique.length) report.push(`${entry.as} ${entry.route}\n  ${unique.join('\n  ')}`);
    expect(unique, unique.join('\n')).toEqual([]);
  });
}
