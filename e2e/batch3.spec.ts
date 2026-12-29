import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { closeSessions, sharedSession, signedIn } from './helpers';
import { closeHqSessions, hqSession, makeRealPng } from './hq-helpers';
import { giveReceptionScanRights } from './test-db';

/**
 * Batch 3 (HQ console): the new screens and flows, small. Run on the isolated stack (see docs/guides/e2e.md).
 * The staff passwords come from .env; the API is reached directly only to make a few scans for the Scan status screen.
 */
const API = process.env.E2E_API_URL || 'http://127.0.0.1:3100';
const RECEPTION = 'kavita.rao@lakeshore.example.org';
const SECRET = /LKSH\d{2,}|GRNF\d+|Rs\.? ?\d|₹/;

async function apiLogin(email: string): Promise<string> {
  const response = await fetch(`${API}/auth/hospital/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      accessCode: 'lakeshore-main',
      email,
      password: process.env.SEED_STAFF_PASSWORD,
    }),
  });
  return ((await response.json()) as { accessToken: string }).accessToken;
}

/** Two scans for two new patients: one reported (all three buttons), one only billed (none). */
async function makeScans(): Promise<void> {
  const call = async (method: string, url: string, token: string, body?: unknown) => {
    const r = await fetch(API + url, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: r.status,
      body: (await r.json().catch(() => null)) as Record<string, unknown> | null,
    };
  };
  const reception = await apiLogin(RECEPTION);
  const tech = await apiLogin('suresh.pillai@lakeshore.example.org');
  const radiologist = await apiLogin('rohan.mehta@lakeshore.example.org');
  const catalogue = await call(
    'GET',
    '/radiology/scans',
    await apiLogin('anjali.nair@lakeshore.example.org'),
  );
  const scans = (catalogue.body?.items ?? []) as Array<{ id: string; pricePaise: number }>;
  const stamp = Date.now();
  for (const [i, reported] of [true, false, true].entries()) {
    const patient = await call('POST', '/patients', reception, {
      name: `Scan Person ${stamp}${i}`,
      gender: 'F',
      dateOfBirth: '1988-03-14',
      phone: `98450${String(10000 + (stamp % 80000) + i * 7)}`,
    });
    const scan = scans[i % scans.length]!;
    const order = await call('POST', '/radiology/orders/reception', reception, {
      patientId: patient.body!.id as string,
      chargeItemIds: [scan.id],
      emergency: false,
      idempotencyKey: `E2E-B3-${stamp}-${i}`,
    });
    const visitId = order.body!.visitId as string;
    const orders = await call('GET', `/opd/visits/${visitId}/investigations`, reception);
    const bill = await call('POST', `/radiology/investigations/${visitId}/bills`, reception, {
      orderIds: (orders.body!.orders as Array<{ id: string }>).map((o) => o.id),
      idempotencyKey: `E2E-B3-B-${stamp}-${i}`,
      expectedTotalPaise: scan.pricePaise,
      payments: [{ paymentModeCode: 'CASH', amountPaise: scan.pricePaise }],
    });
    if (!reported) continue;
    const study = (bill.body!.scans as Array<{ id: string }>)[0]!.id;
    await call('POST', `/radiology/studies/${study}/start`, tech, { contrastUsed: false });
    await call('POST', `/radiology/studies/${study}/complete`, tech, {
      contrastUsed: false,
      usage: [],
    });
    await call('POST', `/radiology/studies/${study}/report/typed`, radiologist, {
      findings: 'The visualised structures appear normal.',
      impression: 'No acute abnormality.',
    });
  }
}

test.afterAll(async () => {
  await closeSessions();
  await closeHqSessions();
});

test.describe('Receptionist: Scan status and the patient form', () => {
  test('Scan status has an Actions column and the buttons stand in the same place on every row', async ({
    browser,
  }) => {
    await giveReceptionScanRights(RECEPTION);
    await makeScans();
    const { page, close } = await signedIn(browser, 'reception', { width: 1440, height: 900 });
    await page.goto('/app/investigations?tab=status');
    await expect(page.getByRole('columnheader', { name: 'Actions' })).toBeVisible();
    const printButtons = page.locator('button', { hasText: 'Print copy' });
    await expect(printButtons.first()).toBeVisible();
    const boxes = await printButtons.evaluateAll((els) =>
      els.map((e) => Math.round(e.getBoundingClientRect().x)),
    );
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    expect(new Set(boxes).size).toBe(1);
    // at about 1024 px the column is still on screen (the buttons stack)
    await page.setViewportSize({ width: 1024, height: 768 });
    const right = await printButtons.first().evaluate((e) => e.getBoundingClientRect().right);
    expect(right).toBeLessThanOrEqual(1024);
    await close();
  });

  test('Register and Edit patient: Patient details, Address, Relation details', async ({
    browser,
  }) => {
    const page = await sharedSession(browser, 'reception');
    const headings = () => page.locator('.patient-form-section-title').allTextContents();
    await page.goto('/app/patients/new');
    await expect(page.getByLabel(/^Full name/)).toBeVisible();
    expect((await headings()).map((h) => h.toLowerCase())).toEqual([
      'patient details',
      'address',
      'relation details',
    ]);
    await page.goto('/app/patients');
    const href = await page.locator('a[href^="/app/patients/c"]').first().getAttribute('href');
    await page.goto(`${href}/edit`);
    await expect(page.getByLabel(/^Full name/)).toBeVisible();
    expect((await headings()).map((h) => h.toLowerCase())).toEqual([
      'patient details',
      'address',
      'relation details',
    ]);
  });
});

async function photoFlow(page: Page, url: string) {
  await page.goto(url);
  // the page is rendered on the server first: a file chosen before it is interactive is lost
  await page.waitForLoadState('networkidle');
  const input = page.locator('input[type=file]');
  await input.setInputFiles({
    name: 'me.png',
    mimeType: 'image/png',
    buffer: makeRealPng(200, 160, [200, 120, 30]),
  });
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Use this photo' }).click();
  await expect(page.getByText('Your photo was saved.')).toBeVisible();
  await expect(page.locator('.shell-user-menu-trigger img')).toBeVisible();
  // a GIF is refused before any crop window opens
  await input.setInputFiles({
    name: 'x.png',
    mimeType: 'image/png',
    buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'),
  });
  await expect(page.getByText('That is not a JPG or PNG picture.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Your photo was removed.')).toBeVisible();
  await expect(page.locator('.shell-user-menu-trigger img')).toHaveCount(0);
}

test.describe('Profile photo', () => {
  test('Technician: add, refuse a GIF, remove', async ({ browser }) => {
    const { page, close } = await signedIn(browser, 'radiotech');
    await photoFlow(page, '/app/profile');
    await close();
  });

  test('HQ Admin: add, refuse a GIF, remove', async ({ browser }) => {
    const page = await hqSession(browser, 'admin');
    await photoFlow(page, '/admin/profile');
  });
});

test.describe('HQ hospital page and Data upload', () => {
  test('the tabs: boxed sections, the terms table, the upload order, the users box', async ({
    browser,
  }) => {
    const page = await hqSession(browser, 'admin');
    await page.goto('/admin');
    // the name is a link, and each row has the Modules and Users shortcuts
    const first = page.locator('a[href^="/admin/hospitals/"]').first();
    const base = (await first.getAttribute('href'))!.split('?')[0]!;
    await expect(page.locator(`a[href="${base}?tab=modules"]`).first()).toBeVisible();
    await expect(page.locator(`a[href="${base}?tab=users"]`).first()).toBeVisible();
    await page.goto(`${base}?tab=modules`);
    await expect(page.getByRole('heading', { name: 'Starter masters' })).toBeVisible();
    await page.goto(`${base}?tab=terms`);
    await expect(page.getByRole('columnheader', { name: 'Standard wording' })).toBeVisible();
    await page.goto(`${base}?tab=upload`);
    await expect(page.getByRole('heading', { name: 'Upload in this order' })).toBeVisible();
    await page.goto(`${base}?tab=users`);
    await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible();
  });

  test('HQ uploads tests for a hospital: check, approve and save', async ({ browser }) => {
    const page = await hqSession(browser, 'admin');
    await page.goto('/admin');
    const link = page.locator('a[href^="/admin/hospitals/"]', { hasText: 'Lakeshore' }).first();
    const base = (await link.getAttribute('href'))!.split('?')[0]!;
    await page.goto(`${base}?tab=upload`);
    const stamp = Date.now();
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Data');
    for (const row of [
      ['Code', 'Name', 'Price', 'Active'],
      [`HQB3${stamp}`, 'Serum creatinine', 250, 'Yes'],
    ]) {
      sheet.addRow(row);
    }
    // the Tests row of the checklist has its own Download sample and Upload buttons
    await expect(
      page.getByRole('link', { name: 'Download sample: Tests and prices' }),
    ).toBeVisible();
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Upload: Tests and prices' }).click(),
    ]);
    await chooser.setFiles({
      name: 'tests.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    });
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('button', { name: 'Save to hospital' }).click();
    await expect(page.getByText(/Saved|saved/).first()).toBeVisible({ timeout: 30_000 });
  });
});

async function activityTexts(page: Page): Promise<string> {
  await expect(page.getByRole('columnheader', { name: 'When' })).toBeVisible();
  return page.locator('main').innerText();
}

test.describe('Activity log', () => {
  test('hospital: the Super Admin sees lines with who and result; the Receptionist has no menu item and is turned away', async ({
    browser,
  }: {
    browser: Browser;
  }) => {
    const { page: reception, close } = await signedIn(browser, 'reception');
    await expect(reception.getByRole('link', { name: 'Activity log' })).toHaveCount(0);
    await reception.goto('/app/activity');
    await expect(reception).toHaveURL(/notice=no-permission/);
    await close();

    const sa = await sharedSession(browser, 'superadmin');
    await sa.goto('/app/activity');
    const text = await activityTexts(sa);
    expect(text).toContain('Signed in');
    await expect(sa.getByRole('columnheader', { name: 'Record' })).toBeVisible();
    // a filter works: only failures
    await sa.getByLabel('Result').selectOption('FAILURE');
    await expect(sa.locator('table').getByText('Done', { exact: true })).toHaveCount(0);
  });

  test('HQ: lines of the hospitals and HQ; no patient name, UHID, bill number or money anywhere', async ({
    browser,
  }) => {
    const page = await hqSession(browser, 'admin');
    await page.goto('/admin/activity');
    const text = await activityTexts(page);
    expect(text).toContain('Signed in');
    expect(text).not.toMatch(SECRET);
    await expect(page.getByRole('columnheader', { name: 'Record' })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'Hospital' })).toBeVisible();
    // a real filter: HQ's own lines
    await page.getByLabel('Module').selectOption('HQ');
    await expect(page.getByText(/lines shown/)).toBeVisible();
  });
});
