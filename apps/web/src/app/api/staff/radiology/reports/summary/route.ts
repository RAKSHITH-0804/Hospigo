import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/radiology/reports/summary: the admin totals for a range of days (from, to). */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query: Record<string, string> = {};
  for (const key of ['from', 'to']) {
    const value = params.get(key);
    if (value) query[key] = value;
  }
  return staffRoute({ method: 'GET', path: '/radiology/reports/summary', query });
}
