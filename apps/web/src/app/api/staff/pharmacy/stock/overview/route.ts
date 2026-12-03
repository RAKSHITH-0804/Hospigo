import { staffRoute } from '@/lib/auth/staff-route';

const FORWARDED = ['q', 'filter', 'page', 'pageSize'] as const;

/** GET /api/staff/pharmacy/stock/overview: one row per medicine (forwards the search, the filter and the page). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of FORWARDED) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({ method: 'GET', path: '/pharmacy/stock/overview', query });
}
