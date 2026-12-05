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

import { GET as getOne } from './[id]/route';
import { PUT as putState } from './lines/[itemId]/state/route';
import { GET as getLog } from './view-log/route';
import { GET as getList } from './route';

const ORIGIN = 'http://127.0.0.1:3001';
const BASE = '/pharmacy/prescriptions';
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const itemCtx = (itemId: string) => ({ params: Promise.resolve({ itemId }) });
const put = (headers: Record<string, string> = {}, body: unknown = { state: 'NOT_TAKEN' }) =>
  new Request(`${ORIGIN}/api/staff/pharmacy/prescriptions/lines/x/state`, {
    method: 'PUT',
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

describe('prescription inbox routes of the web app', () => {
  it('the list forwards only q, filter, page and pageSize', async () => {
    await getList(
      new Request(`${ORIGIN}/x?q=asha&filter=all&page=2&pageSize=10&branchId=evil&empty=`),
    );
    expect(callStaffApiMock).toHaveBeenLastCalledWith(BASE, {
      method: 'GET',
      query: { q: 'asha', filter: 'all', page: '2', pageSize: '10' },
    });
  });

  it('opening one encodes the id; the log forwards only the page', async () => {
    await getOne(new Request(`${ORIGIN}/x`), idCtx('a/b'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith(`${BASE}/a%2Fb`, {
      method: 'GET',
      query: undefined,
    });
    await getLog(new Request(`${ORIGIN}/x?page=3&tenantId=evil`));
    expect(callStaffApiMock).toHaveBeenLastCalledWith(`${BASE}/view-log`, {
      method: 'GET',
      query: { page: '3' },
    });
  });

  it('marking a line is a PUT with the body to the encoded id', async () => {
    await putState(put({}, { state: 'BOUGHT_OUTSIDE' }), itemCtx('i/1'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith(`${BASE}/lines/i%2F1/state`, {
      method: 'PUT',
      query: undefined,
      body: { state: 'BOUGHT_OUTSIDE' },
    });
  });

  it('refuses a foreign Origin (403), a stale tab (409) and a body that is not an object (400)', async () => {
    expect((await putState(put({ Origin: 'https://evil.example' }), itemCtx('i1'))).status).toBe(
      403,
    );
    expect((await putState(put({ 'x-hospigo-branch': 'branch-2' }), itemCtx('i1'))).status).toBe(
      409,
    );
    expect((await putState(put({}, [1]), itemCtx('i1'))).status).toBe(400);
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('answers JSON 401 without the cookie, and passes a refusal on as FORBIDDEN', async () => {
    hasAccessCookie = false;
    const responses = [
      await getList(new Request(`${ORIGIN}/x`)),
      await getOne(new Request(`${ORIGIN}/x`), idCtx('i1')),
      await getLog(new Request(`${ORIGIN}/x`)),
      await putState(put(), itemCtx('i1')),
    ];
    expect(responses.map((r) => r.status)).toEqual([401, 401, 401, 401]);
    expect(callStaffApiMock).not.toHaveBeenCalled();
    hasAccessCookie = true;
    callStaffApiMock.mockResolvedValueOnce({ ok: false, status: 403, body: {} });
    const res = await getList(new Request(`${ORIGIN}/x`));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
  });
});
