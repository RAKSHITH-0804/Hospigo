/**
 * @jest-environment node
 */

const ACCESS_COOKIE = `h.${Buffer.from(JSON.stringify({ branchId: 'branch-1' })).toString('base64url')}.s`;
const callStaffApiMock = jest.fn();
let hasAccessCookie = true;

jest.mock('@/lib/auth/staff-api', () => ({
  callStaffApi: (...args: unknown[]) => callStaffApiMock(...args),
}));

jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      hasAccessCookie && name === 'hospigo_access' ? { value: ACCESS_COOKIE } : undefined,
  }),
}));

import { POST as approve } from './[id]/approve/route';
import { GET as getErrors } from './[id]/errors/route';
import { GET as getOne } from './[id]/route';
import { POST as undo } from './[id]/undo/route';
import { GET as getTemplate } from './template/route';
import { GET as getList, POST as upload } from './route';

const ORIGIN = 'http://127.0.0.1:3001';
const BASE = '/pharmacy/stock/opening-imports';
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const write = (headers: Record<string, string> = {}, body: unknown = {}) =>
  new Request(`${ORIGIN}/api/staff/pharmacy/stock/opening-imports/x/approve`, {
    method: 'POST',
    headers: {
      Origin: ORIGIN,
      'Content-Type': 'application/json',
      'x-hospigo-branch': 'branch-1',
      ...headers,
    },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  callStaffApiMock.mockReset();
  hasAccessCookie = true;
  callStaffApiMock.mockResolvedValue({ ok: true, status: 200, data: { ok: true } });
});

describe('opening stock routes of the web app', () => {
  it('GET list forwards only the page; GET one forwards only filter, page and pageSize', async () => {
    await getList(new Request(`${ORIGIN}/x?page=2&tenantId=evil`));
    expect(callStaffApiMock).toHaveBeenLastCalledWith(BASE, {
      method: 'GET',
      query: { page: '2' },
    });
    await getOne(
      new Request(`${ORIGIN}/x?filter=errors&page=3&pageSize=10&branchId=evil`),
      idCtx('a/b'),
    );
    expect(callStaffApiMock).toHaveBeenLastCalledWith(`${BASE}/a%2Fb`, {
      method: 'GET',
      query: { filter: 'errors', page: '3', pageSize: '10' },
    });
  });

  it('approve and undo are POSTs with an empty JSON body to the encoded id', async () => {
    await approve(write(), idCtx('a/b'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith(`${BASE}/a%2Fb/approve`, {
      method: 'POST',
      query: undefined,
      body: {},
    });
    await undo(write(), idCtx('i1'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith(`${BASE}/i1/undo`, {
      method: 'POST',
      query: undefined,
      body: {},
    });
  });

  it('refuses a foreign Origin (403), a stale tab (409) and a body that is not an object (400)', async () => {
    for (const call of [
      (r: Request) => approve(r, idCtx('i1')),
      (r: Request) => undo(r, idCtx('i1')),
    ]) {
      expect((await call(write({ Origin: 'https://evil.example' }))).status).toBe(403);
      expect((await call(write({ 'x-hospigo-branch': 'branch-2' }))).status).toBe(409);
      expect((await call(write({}, [1]))).status).toBe(400);
    }
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('answers JSON 401 without the cookie on every route, and never calls the API', async () => {
    hasAccessCookie = false;
    const responses = [
      await getList(new Request(`${ORIGIN}/x`)),
      await getOne(new Request(`${ORIGIN}/x`), idCtx('i1')),
      await getErrors(new Request(`${ORIGIN}/x`), idCtx('i1')),
      await getTemplate(),
      await approve(write(), idCtx('i1')),
      await undo(write(), idCtx('i1')),
    ];
    expect(responses.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 401]);
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('the upload needs a multipart form from this site with exactly one file', async () => {
    const json = new Request(`${ORIGIN}/x`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect((await upload(json)).status).toBe(415);
    const form = new FormData();
    form.append('file', new File(['x'], 'a.xlsx'));
    form.append('other', 'y');
    const two = new Request(`${ORIGIN}/x`, {
      method: 'POST',
      headers: { Origin: ORIGIN },
      body: form,
    });
    expect((await upload(two)).status).toBe(400);
    const foreign = new Request(`${ORIGIN}/x`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
      body: form,
    });
    expect((await upload(foreign)).status).toBe(403);
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('passes a refusal on as FORBIDDEN, never redirecting', async () => {
    callStaffApiMock.mockResolvedValueOnce({ ok: false, status: 403, body: {} });
    const res = await getList(new Request(`${ORIGIN}/x`));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
  });
});
