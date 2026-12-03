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

import { GET as getExport } from './export/route';
import { PUT as putOne } from './[id]/route';
import { GET as getList, POST as postOne } from './route';

const ORIGIN = 'http://127.0.0.1:3001';
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });

const write = (
  method: string,
  headers: Record<string, string> = {},
  body: unknown = { name: 'x' },
) =>
  new Request(`${ORIGIN}/api/staff/pharmacy/suppliers`, {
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

describe('GET /api/staff/pharmacy/suppliers', () => {
  it('forwards only the known query values', async () => {
    await getList(
      new Request(
        `${ORIGIN}/api/staff/pharmacy/suppliers?q=acme&active=true&page=2&pageSize=10&tenantId=evil&empty=`,
      ),
    );
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/suppliers', {
      method: 'GET',
      query: { q: 'acme', active: 'true', page: '2', pageSize: '10' },
    });
  });

  it('answers JSON 401 without the cookie and never calls the API', async () => {
    hasAccessCookie = false;
    expect((await getList(new Request(`${ORIGIN}/x`))).status).toBe(401);
    expect((await getExport()).status).toBe(401);
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('passes a refusal on as FORBIDDEN, never redirecting', async () => {
    callStaffApiMock.mockResolvedValueOnce({ ok: false, status: 403, body: {} });
    const res = await getList(new Request(`${ORIGIN}/x`));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
  });
});

describe('the writes', () => {
  it('POST adds a supplier and PUT changes one (the id is encoded)', async () => {
    await postOne(write('POST', {}, { code: 'A1', name: 'Alpha' }));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/suppliers', {
      method: 'POST',
      query: undefined,
      body: { code: 'A1', name: 'Alpha' },
    });
    await putOne(write('PUT', {}, { active: false }), idCtx('a/b'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/suppliers/a%2Fb', {
      method: 'PUT',
      query: undefined,
      body: { active: false },
    });
  });

  it('refuses a foreign Origin (403), a stale tab (409) and a body that is not an object (400)', async () => {
    const calls: Array<(r: Request) => Promise<Response>> = [
      (r) => postOne(r),
      (r) => putOne(r, idCtx('s1')),
    ];
    for (const call of calls) {
      expect((await call(write('POST', { Origin: 'https://evil.example' }))).status).toBe(403);
      const stale = await call(write('POST', { 'x-hospigo-branch': 'branch-2' }));
      expect(stale.status).toBe(409);
      expect((await stale.json()).code).toBe('BRANCH_CHANGED');
      expect((await call(write('POST', {}, [1]))).status).toBe(400);
    }
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('passes the refusal code and reason on, nothing else', async () => {
    callStaffApiMock.mockResolvedValueOnce({
      ok: false,
      status: 409,
      body: { code: 'PHARMACY_CONFLICT', reason: 'CODE_USED', secret: 'x', stack: 'boom' },
    });
    const res = await postOne(write('POST'));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: 'PHARMACY_CONFLICT', reason: 'CODE_USED' });
  });
});

describe('GET /api/staff/pharmacy/suppliers/export', () => {
  it('passes the Excel bytes on as a download that is never cached', async () => {
    const bytes = new Uint8Array([80, 75, 3, 4]).buffer;
    callStaffApiMock.mockResolvedValueOnce({ ok: true, status: 200, data: bytes });
    const res = await getExport();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('spreadsheetml');
    expect(res.headers.get('content-disposition')).toContain('suppliers.xlsx');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(callStaffApiMock).toHaveBeenCalledWith(
      '/pharmacy/suppliers/export',
      expect.objectContaining({ method: 'GET', raw: true }),
    );
  });
});
