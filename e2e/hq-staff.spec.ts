import { expect, test } from '@playwright/test';
import { closeSessions, copy, sharedSession } from './helpers';
import { closeHqSessions, hqSession } from './hq-helpers';

/**
 * Phase 2.4 security lines, seen from the browser stack: HQ Staff without the tick (the seeded HQ Staff
 * holds only "see the hospitals" and "see counts and health"), and a hospital person who must not reach HQ.
 */
const con = copy.admin.console;
const hq = copy.admin.hq;

test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
  await closeHqSessions();
  await closeSessions();
});

let northId = '';

test('HQ Staff sees only the assigned hospital, with no edit buttons', async ({ browser }) => {
  const page = await hqSession(browser, 'staff');
  await page.goto('/admin', { waitUntil: 'networkidle' });
  await expect(page.getByRole('row', { name: /Lakeshore Hospital/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Greenfield Hospital/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: con.navEmployees })).toHaveCount(0);
  await page
    .getByRole('row', { name: /Lakeshore Hospital/ })
    .getByRole('link', { name: hq.open })
    .click();
  await expect(page).toHaveURL(/\/admin\/hospitals\//);
  northId = page.url().split('/').pop() ?? '';
  // Branches: no add, edit or switch off
  await page.getByRole('tab', { name: hq.tabBranches }).click();
  await expect(page.getByRole('button', { name: con.branchAdd })).toHaveCount(0);
  await expect(page.getByRole('button', { name: con.branchEdit })).toHaveCount(0);
  await expect(page.getByRole('button', { name: con.branchSwitchOff })).toHaveCount(0);
  // Modules: nothing can be saved
  await page.getByRole('tab', { name: hq.tabModules }).click();
  const save = page.getByRole('button', { name: con.modulesSave });
  if ((await save.count()) > 0) {
    await expect(save).toBeDisabled();
  }
  // Super Admin: no reset button
  await page.getByRole('tab', { name: hq.tabSuperAdmin }).click();
  await expect(page.getByRole('button', { name: hq.superAdminReset })).toHaveCount(0);
});

test('HQ Staff without the tick is refused by the server; an HQ Admin is not (same calls, harmless bodies)', async ({
  browser,
}) => {
  const staff = await hqSession(browser, 'staff');
  const admin = await hqSession(browser, 'admin');
  expect(northId.length).toBeGreaterThan(5);
  const base = '/api/staff/indigo';
  // The bodies are harmless on purpose (empty or invalid): an HQ Admin gets 400/404/409, never a change.
  const attempts: Array<[string, string, object]> = [
    ['put', `${base}/hospitals/${northId}/modules`, { moduleCodes: [] }],
    ['post', `${base}/hospitals/${northId}/branches`, { code: '', name: '', moduleCodes: [] }],
    ['patch', `${base}/hospitals/${northId}/branches/none`, { bogus: 1 }],
    ['post', `${base}/hospitals`, {}],
    ['post', `${base}/employees`, {}],
    ['post', `${base}/hospitals/${northId}/super-admins`, {}],
  ];
  // the web side checks the browser origin first: send the right one, so only the permission decides
  const call = (who: typeof staff, method: string, url: string, data: object) =>
    who.request.fetch(url, {
      method: method.toUpperCase(),
      data,
      headers: { origin: new URL(who.url()).origin },
    });
  for (const [method, url, data] of attempts) {
    const refused = await call(staff, method, url, data);
    expect(refused.status(), `HQ Staff ${method} ${url}`).toBe(403);
    const control = await call(admin, method, url, data);
    expect([400, 404, 409, 422], `HQ Admin ${method} ${url} (control)`).toContain(control.status());
  }
  // the HQ Staff page is for an HQ Admin only
  await staff.goto('/admin/employees', { waitUntil: 'networkidle' });
  await expect(staff.getByText(con.ownerOnly)).toBeVisible();
  await expect(staff.getByRole('button', { name: con.employeeCreate })).toHaveCount(0);
});

test('HQ Staff cannot reach patient data or hospital routes', async ({ browser }) => {
  const page = await hqSession(browser, 'staff');
  for (const url of ['/api/staff/patients', '/api/staff/opd/queue', '/api/staff/opd/visits']) {
    const status = (await page.request.get(url)).status();
    expect([401, 403, 404, 405], url).toContain(status);
  }
  // and the pages of the hospital app send HQ back to the HQ console or the login
  await page.goto('/app/patients');
  await expect(page).not.toHaveURL(/\/app\/patients/);
});

test('A hospital person cannot reach HQ routes or pages', async ({ browser }) => {
  const page = await sharedSession(browser, 'superadmin');
  for (const url of [
    '/api/staff/indigo/library',
    `/api/staff/indigo/hospitals/${northId}/terminology`,
    `/api/staff/indigo/hospitals/${northId}/library`,
  ]) {
    const status = (await page.request.get(url)).status();
    expect([401, 403], url).toContain(status);
  }
  // a write with the right browser origin: only the missing HQ identity can refuse it
  const active = (await (await page.request.get('/api/auth/active-branch')).json()) as {
    activeBranchId: string;
  };
  const put = await page.request.put(`/api/staff/indigo/hospitals/${northId}/modules`, {
    data: { moduleCodes: [] },
    headers: { origin: new URL(page.url()).origin, 'x-hospigo-branch': active.activeBranchId },
  });
  expect([401, 403]).toContain(put.status());
  await page.goto('/admin');
  await expect(page).not.toHaveURL(/\/admin\/?$/);
});

test('A hospital WRITE with a branch header that is not the signed-in branch is refused', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'reception');
  const wrong = await page.request.post('/api/staff/patients', {
    headers: {
      'x-hospigo-branch': 'clzzzzzzzzzzzzzzzzzzzzzzz',
      origin: new URL(page.url()).origin,
    },
    data: {},
  });
  expect(wrong.status()).toBe(409);
  // a read with the same header is served from the signed-in branch only (the header is not what scopes it)
  const read = await page.request.get('/api/staff/opd/queue', {
    headers: { 'x-hospigo-branch': 'clzzzzzzzzzzzzzzzzzzzzzzz' },
  });
  expect(read.status()).toBe(200);
});

test('A hospital cookie edited to look like an HQ token skips the web stale-tab check but is still refused by the API', async ({
  browser,
}) => {
  // The 2.4 fix skips the branch-header check for HQ-looking tokens (HQ has no branch). That check is
  // only a stale-tab guard: the API verifies the signature, so an edited token gets no access at all.
  const page = await sharedSession(browser, 'reception');
  const jar = await page.context().cookies();
  const access = jar.find((c) => c.name === 'hospigo_access');
  expect(access, 'the access cookie').toBeTruthy();
  const [head, payload, signature] = (access as { value: string }).value.split('.');
  const edited = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
  edited.tokenType = 'HQ';
  const forged = [head, Buffer.from(JSON.stringify(edited)).toString('base64url'), signature].join(
    '.',
  );
  const others = jar.filter((c) => c.name !== 'hospigo_access').map((c) => `${c.name}=${c.value}`);
  const origin = new URL(page.url()).origin;
  const response = await page.context().request.post(`${origin}/api/staff/patients`, {
    headers: {
      origin,
      cookie: [`hospigo_access=${forged}`, ...others].join('; '),
      'x-hospigo-branch': 'clzzzzzzzzzzzzzzzzzzzzzzz',
    },
    data: { fullName: 'Forged' },
  });
  expect([401, 403]).toContain(response.status());
});
