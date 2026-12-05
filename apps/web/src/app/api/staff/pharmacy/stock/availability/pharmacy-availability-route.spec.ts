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

import { GET } from './route';

const ORIGIN = 'http://127.0.0.1:3001';

beforeEach(() => {
  callStaffApiMock.mockReset();
  hasAccessCookie = true;
  callStaffApiMock.mockResolvedValue({ ok: true, status: 200, data: { items: [] } });
});

describe('GET /api/staff/pharmacy/stock/availability', () => {
  it('forwards only the medicine ids', async () => {
    await GET(new Request(`${ORIGIN}/x?medicineIds=a,b&branchId=evil&tenantId=evil`));
    expect(callStaffApiMock).toHaveBeenLastCalledWith('/pharmacy/stock/availability', {
      method: 'GET',
      query: { medicineIds: 'a,b' },
    });
  });

  it('answers JSON 401 without the cookie and passes a refusal on as FORBIDDEN', async () => {
    hasAccessCookie = false;
    expect((await GET(new Request(`${ORIGIN}/x?medicineIds=a`))).status).toBe(401);
    expect(callStaffApiMock).not.toHaveBeenCalled();
    hasAccessCookie = true;
    callStaffApiMock.mockResolvedValueOnce({ ok: false, status: 403, body: {} });
    const res = await GET(new Request(`${ORIGIN}/x?medicineIds=a`));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
  });
});
