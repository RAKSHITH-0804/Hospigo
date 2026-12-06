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

import { POST as readNotice } from '../notices/[id]/read/route';
import { GET as getNotices } from '../notices/route';
import { GET as getBranches } from './branches/route';
import { GET as getOne } from './[id]/route';
import { POST as receive } from './[id]/receive/route';
import { GET as getList, POST as send } from './route';

const ORIGIN = 'http://127.0.0.1:3001';
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (headers: Record<string, string> = {}, body: unknown = { lines: [] }) =>
  new Request(`${ORIGIN}/api/staff/pharmacy/transfers`, {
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

describe('transfer and notice routes of the web app', () => {
  it('the list forwards only box, status and page; one transfer and the branches go straight through', async () => {
    await getList(new Request(`${ORIGIN}/x?box=in&status=IN_TRANSIT&page=2&branchId=evil&empty=`));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/transfers', {
      method: 'GET',
      query: { box: 'in', status: 'IN_TRANSIT', page: '2' },
    });
    await getOne(new Request(`${ORIGIN}/x`), idCtx('a/b'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/transfers/a%2Fb', {
      method: 'GET',
      query: undefined,
    });
    await getBranches();
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/transfers/branches', {
      method: 'GET',
      query: undefined,
    });
  });

  it('sending and confirming are POSTs with the body; the id is encoded', async () => {
    await send(
      post(
        {},
        { toBranchId: 'b2', lines: [{ medicineId: 'm', enteredUnit: 'PACK', enteredQuantity: 1 }] },
      ),
    );
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/transfers', {
      method: 'POST',
      query: undefined,
      body: {
        toBranchId: 'b2',
        lines: [{ medicineId: 'm', enteredUnit: 'PACK', enteredQuantity: 1 }],
      },
    });
    await receive(post({}, { lines: [{ lineId: 'l1', quantityReceived: 3 }] }), idCtx('t/1'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/transfers/t%2F1/receive', {
      method: 'POST',
      query: undefined,
      body: { lines: [{ lineId: 'l1', quantityReceived: 3 }] },
    });
  });

  it('the notices forward only unread and page; marking one read is a POST', async () => {
    await getNotices(new Request(`${ORIGIN}/x?unread=true&page=2&tenantId=evil`));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/notices', {
      method: 'GET',
      query: { unread: 'true', page: '2' },
    });
    await readNotice(post({}, {}), idCtx('n1'));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/notices/n1/read', {
      method: 'POST',
      query: undefined,
      body: {},
    });
  });

  it('refuses a foreign Origin (403), a stale tab (409) and a body that is not an object (400)', async () => {
    for (const call of [
      (r: Request) => send(r),
      (r: Request) => receive(r, idCtx('t1')),
      (r: Request) => readNotice(r, idCtx('n1')),
    ]) {
      expect((await call(post({ Origin: 'https://evil.example' }))).status).toBe(403);
      expect((await call(post({ 'x-hospigo-branch': 'branch-2' }))).status).toBe(409);
      expect((await call(post({}, [1]))).status).toBe(400);
    }
    expect(callStaffApiMock).not.toHaveBeenCalled();
  });

  it('answers JSON 401 without the cookie, and passes a refusal on as FORBIDDEN', async () => {
    hasAccessCookie = false;
    const responses = [
      await getList(new Request(`${ORIGIN}/x`)),
      await getOne(new Request(`${ORIGIN}/x`), idCtx('t1')),
      await getBranches(),
      await getNotices(new Request(`${ORIGIN}/x`)),
      await send(post()),
      await receive(post(), idCtx('t1')),
      await readNotice(post({}, {}), idCtx('n1')),
    ];
    expect(responses.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 401, 401]);
    expect(callStaffApiMock).not.toHaveBeenCalled();
    hasAccessCookie = true;
    callStaffApiMock.mockResolvedValueOnce({ ok: false, status: 403, body: {} });
    const res = await getList(new Request(`${ORIGIN}/x`));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
  });
});
