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

import { POST as approve } from './audits/[id]/approve/route';
import { POST as cancel } from './audits/[id]/cancel/route';
import { PUT as counts } from './audits/[id]/counts/route';
import { GET as getAudit } from './audits/[id]/route';
import { GET as listAudits, POST as startAudit } from './audits/route';
import { POST as dispose } from './disposals/route';
import { GET as getReturn } from './supplier-returns/[id]/route';
import { GET as listReturns, POST as createReturn } from './supplier-returns/route';
import { POST as writeOff } from './write-offs/route';

const ORIGIN = 'http://127.0.0.1:3001';
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const write = (method: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/x`, {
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

describe('stock change routes of the web app', () => {
  it('each write goes to its own API path with the body', async () => {
    const cases: Array<[() => Promise<Response>, string, string]> = [
      [() => writeOff(write('POST', { a: 1 })), 'POST', '/pharmacy/stock/write-offs'],
      [() => dispose(write('POST', { a: 1 })), 'POST', '/pharmacy/stock/disposals'],
      [() => createReturn(write('POST', { a: 1 })), 'POST', '/pharmacy/stock/supplier-returns'],
      [() => startAudit(write('POST', { a: 1 })), 'POST', '/pharmacy/stock/audits'],
      [
        () => counts(write('PUT', { a: 1 }), idCtx('a/b')),
        'PUT',
        '/pharmacy/stock/audits/a%2Fb/counts',
      ],
      [() => approve(write('POST'), idCtx('a1')), 'POST', '/pharmacy/stock/audits/a1/approve'],
      [() => cancel(write('POST'), idCtx('a1')), 'POST', '/pharmacy/stock/audits/a1/cancel'],
    ];
    for (const [call, method, path] of cases) {
      callStaffApiMock.mockClear();
      expect((await call()).status).toBe(200);
      expect(callStaffApiMock).toHaveBeenCalledTimes(1);
      expect(callStaffApiMock.mock.calls[0]![0]).toBe(path);
      expect(callStaffApiMock.mock.calls[0]![1]).toMatchObject({ method });
    }
  });

  it('reads forward only the page and encode the id', async () => {
    await listReturns(new Request(`${ORIGIN}/x?page=2&branchId=evil`));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/stock/supplier-returns', {
      method: 'GET',
      query: { page: '2' },
    });
    await listAudits(new Request(`${ORIGIN}/x`));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/stock/audits', {
      method: 'GET',
      query: {},
    });
    await getReturn(new Request(`${ORIGIN}/x`), idCtx('r/1'));
    expect(callStaffApiMock.mock.calls.at(-1)![0]).toBe('/pharmacy/stock/supplier-returns/r%2F1');
    await getAudit(new Request(`${ORIGIN}/x`), idCtx('a/1'));
    expect(callStaffApiMock.mock.calls.at(-1)![0]).toBe('/pharmacy/stock/audits/a%2F1');
  });

  it('a write from another origin, without JSON or without a session is refused before the API', async () => {
    const other = await writeOff(write('POST', {}, { Origin: 'https://evil.example' }));
    expect([other.status, await other.json()]).toEqual([403, { code: 'UNKNOWN' }]);
    const noJson = await writeOff(
      new Request(`${ORIGIN}/x`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'text/plain' },
        body: 'x',
      }),
    );
    expect([noJson.status, await noJson.json()]).toEqual([415, { code: 'UNKNOWN' }]);
    const array = await writeOff(write('POST', [1]));
    expect([array.status, await array.json()]).toEqual([400, { code: 'UNKNOWN' }]);
    expect(callStaffApiMock).not.toHaveBeenCalled();
    hasAccessCookie = false;
    const noSession = await writeOff(write('POST', {}));
    expect(noSession.status).toBe(401);
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });
});
