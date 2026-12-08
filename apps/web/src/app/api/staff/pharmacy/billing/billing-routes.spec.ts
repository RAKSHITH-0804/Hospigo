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

import { GET, PATCH, POST, PUT } from './[...path]/route';

const ORIGIN = 'http://127.0.0.1:3001';
const ctx = (...path: string[]) => ({ params: Promise.resolve({ path }) });
const write = (body: unknown = { a: 1 }, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/staff/pharmacy/billing/x`, {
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

describe('the Pharmacy billing route handler', () => {
  it('a read goes to the API path with only the allowed query keys', async () => {
    await GET(new Request(`${ORIGIN}/x?q=pcm&page=2&branchId=evil`), ctx('counter', 'medicines'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/counter/medicines', {
      method: 'GET',
      query: { q: 'pcm', page: '2' },
    });
  });

  it('a write goes through the same-origin, JSON and branch checks and carries only the body', async () => {
    await POST(write({ lines: [] }), ctx('sales', 'quote'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith(
      '/pharmacy/sales/quote',
      expect.objectContaining({ method: 'POST', body: { lines: [] } }),
    );
    callStaffApiMock.mockClear();
    expect(
      (await POST(write({ a: 1 }, { Origin: 'http://evil.example' }), ctx('sales'))).status,
    ).toBeGreaterThanOrEqual(400);
    expect(
      (await POST(write({ a: 1 }, { 'x-hospigo-branch': 'other' }), ctx('sales'))).status,
    ).toBe(409);
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('a path or a method that is not on the list is a 404 and the API is never called', async () => {
    for (const [fn, path] of [
      [GET, ['medicines']],
      [GET, ['..', 'auth']],
      [PUT, ['sales']],
      [PATCH, ['sales', 'abc']],
      [POST, ['dues', 'export']],
    ] as const) {
      const res = await fn(write(), ctx(...path));
      expect({ path, status: res.status }).toEqual({ path, status: 404 });
    }
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('no access cookie is a JSON 401, an API refusal keeps its reason and the numbers that explain it', async () => {
    hasAccessCookie = false;
    expect((await GET(new Request(`${ORIGIN}/x`), ctx('home-summary'))).status).toBe(401);
    hasAccessCookie = true;
    callStaffApiMock.mockResolvedValue({
      ok: false,
      status: 409,
      body: {
        code: 'PHARMACY_CONFLICT',
        reason: 'CREDIT_LIMIT_EXCEEDED',
        limitPaise: 15000,
        outstandingPaise: 12000,
        stray: 'x',
      },
    });
    const res = await POST(write({ lines: [] }), ctx('sales'));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      code: 'PHARMACY_CONFLICT',
      reason: 'CREDIT_LIMIT_EXCEEDED',
      limitPaise: 15000,
      outstandingPaise: 12000,
    });
  });

  it('an Excel download passes the bytes with its file name', async () => {
    callStaffApiMock.mockResolvedValue({ ok: true, status: 200, data: new ArrayBuffer(4) });
    const res = await GET(new Request(`${ORIGIN}/x`), ctx('dues', 'export'));
    expect(res.headers.get('content-disposition')).toContain('pharmacy-dues.xlsx');
  });
});
