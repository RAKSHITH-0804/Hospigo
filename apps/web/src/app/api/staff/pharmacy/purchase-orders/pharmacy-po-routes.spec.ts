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

import { GET as getPrices } from '../medicines/[id]/supplier-prices/route';
import { POST as act } from './[id]/[action]/route';
import { GET as getOne, PUT as putOne } from './[id]/route';
import { GET as getList, POST as create } from './route';

const ORIGIN = 'http://127.0.0.1:3001';
const BASE = '/pharmacy/purchase-orders';
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const actCtx = (id: string, action: string) => ({ params: Promise.resolve({ id, action }) });
const write = (
  method: string,
  headers: Record<string, string> = {},
  body: unknown = { lines: [] },
) =>
  new Request(`${ORIGIN}/api/staff/pharmacy/purchase-orders`, {
    method,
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

describe('purchase order routes of the web app', () => {
  it('the list forwards only status, supplierId, q and page; one order and the price history go straight through', async () => {
    await getList(
      new Request(`${ORIGIN}/x?status=SENT&supplierId=s1&q=PO&page=2&branchId=evil&empty=`),
    );
    expect(callStaffApiMock).toHaveBeenLastCalledWith(BASE, {
      method: 'GET',
      query: { status: 'SENT', supplierId: 's1', q: 'PO', page: '2' },
    });
    await getOne(new Request(`${ORIGIN}/x`), idCtx('a/b'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith(`${BASE}/a%2Fb`, {
      method: 'GET',
      query: undefined,
    });
    await getPrices(new Request(`${ORIGIN}/x?supplierId=s1&page=3&tenantId=evil`), idCtx('m/1'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/medicines/m%2F1/supplier-prices', {
      method: 'GET',
      query: { supplierId: 's1', page: '3' },
    });
  });

  it('create and change are writes with the body; the id is encoded', async () => {
    await create(write('POST', {}, { supplierId: 's', lines: [{ medicineId: 'm' }] }));
    expect(callStaffApiMock).toHaveBeenLastCalledWith(BASE, {
      method: 'POST',
      query: undefined,
      body: { supplierId: 's', lines: [{ medicineId: 'm' }] },
    });
    await putOne(write('PUT', {}, { supplierId: 's', lines: [] }), idCtx('o/1'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith(`${BASE}/o%2F1`, {
      method: 'PUT',
      query: undefined,
      body: { supplierId: 's', lines: [] },
    });
  });

  it('only the known actions pass, with the body, to the encoded id', async () => {
    for (const action of ['send', 'approve', 'reject', 'cancel', 'close', 'receive']) {
      await act(write('POST', {}, { a: 1 }), actCtx('o1', action));
      expect(callStaffApiMock).toHaveBeenLastCalledWith(`${BASE}/o1/${action}`, {
        method: 'POST',
        query: undefined,
        body: { a: 1 },
      });
    }
    callStaffApiMock.mockClear();
    for (const action of ['delete', 'send/../x', 'SEND', '']) {
      expect((await act(write('POST'), actCtx('o1', action))).status).toBe(404);
    }
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('refuses a foreign Origin (403), a stale tab (409) and a body that is not an object (400)', async () => {
    const calls: Array<(r: Request) => Promise<Response>> = [
      (r) => create(r),
      (r) => putOne(r, idCtx('o1')),
      (r) => act(r, actCtx('o1', 'send')),
    ];
    for (const call of calls) {
      expect((await call(write('POST', { Origin: 'https://evil.example' }))).status).toBe(403);
      expect((await call(write('POST', { 'x-hospigo-branch': 'branch-2' }))).status).toBe(409);
      expect((await call(write('POST', {}, [1]))).status).toBe(400);
    }
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('answers JSON 401 without the cookie, and passes a refusal on as FORBIDDEN', async () => {
    hasAccessCookie = false;
    const responses = [
      await getList(new Request(`${ORIGIN}/x`)),
      await getOne(new Request(`${ORIGIN}/x`), idCtx('o1')),
      await getPrices(new Request(`${ORIGIN}/x`), idCtx('m1')),
      await create(write('POST')),
      await putOne(write('PUT'), idCtx('o1')),
      await act(write('POST'), actCtx('o1', 'send')),
    ];
    expect(responses.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 401]);
    expect(callStaffApiMock).not.toHaveBeenCalled();
    hasAccessCookie = true;
    callStaffApiMock.mockResolvedValueOnce({ ok: false, status: 403, body: {} });
    const res = await getList(new Request(`${ORIGIN}/x`));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
  });
});
