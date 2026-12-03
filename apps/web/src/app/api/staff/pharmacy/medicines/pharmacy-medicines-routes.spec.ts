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
import { PUT as putBranch } from './[id]/branches/[branchId]/route';
import { PUT as putOne } from './[id]/route';
import { GET as getList, POST as postOne } from './route';

const ORIGIN = 'http://127.0.0.1:3001';
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const branchCtx = (id: string, branchId: string) => ({ params: Promise.resolve({ id, branchId }) });

const write = (
  method: string,
  headers: Record<string, string> = {},
  body: unknown = { name: 'x' },
) =>
  new Request(`${ORIGIN}/api/staff/pharmacy/medicines`, {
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

describe('GET /api/staff/pharmacy/medicines', () => {
  it('forwards only the known query values', async () => {
    await getList(
      new Request(
        `${ORIGIN}/api/staff/pharmacy/medicines?q=para&active=true&schedule=H&branchId=b1&branchEnabled=no&page=2&pageSize=10&tenantId=evil&empty=`,
      ),
    );
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/medicines', {
      method: 'GET',
      query: {
        q: 'para',
        active: 'true',
        schedule: 'H',
        branchId: 'b1',
        branchEnabled: 'no',
        page: '2',
        pageSize: '10',
      },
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
  it('POST adds a medicine through the branch-guarded call', async () => {
    const res = await postOne(write('POST', {}, { code: 'A1', name: 'Alpha' }));
    expect(res.status).toBe(200);
    expect(callStaffApiMock).toHaveBeenCalledWith('/pharmacy/medicines', {
      method: 'POST',
      query: undefined,
      body: { code: 'A1', name: 'Alpha' },
    });
  });

  it('PUT changes a medicine and encodes the id', async () => {
    await putOne(write('PUT', {}, { active: false }), idCtx('a/b'));
    expect(callStaffApiMock).toHaveBeenCalledWith('/pharmacy/medicines/a%2Fb', {
      method: 'PUT',
      query: undefined,
      body: { active: false },
    });
  });

  it('PUT switches a branch and encodes both ids', async () => {
    await putBranch(write('PUT', {}, { enabled: false }), branchCtx('m 1', 'b/2'));
    expect(callStaffApiMock).toHaveBeenCalledWith('/pharmacy/medicines/m%201/branches/b%2F2', {
      method: 'PUT',
      query: undefined,
      body: { enabled: false },
    });
  });

  it('refuses a foreign Origin (403), a stale tab (409) and a body that is not an object (400) for every write', async () => {
    const calls: Array<(r: Request) => Promise<Response>> = [
      (r) => postOne(r),
      (r) => putOne(r, idCtx('m1')),
      (r) => putBranch(r, branchCtx('m1', 'b1')),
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

describe('GET /api/staff/pharmacy/medicines/export', () => {
  it('passes the Excel bytes on as a download that is never cached', async () => {
    const bytes = new Uint8Array([80, 75, 3, 4]).buffer;
    callStaffApiMock.mockResolvedValueOnce({ ok: true, status: 200, data: bytes });
    const res = await getExport();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('spreadsheetml');
    expect(res.headers.get('content-disposition')).toContain('medicines.xlsx');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(callStaffApiMock).toHaveBeenCalledWith(
      '/pharmacy/medicines/export',
      expect.objectContaining({ method: 'GET', raw: true }),
    );
  });
});
