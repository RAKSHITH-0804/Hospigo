import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

const FORWARDED = ['q', 'active', 'page', 'pageSize'] as const;

/** GET /api/staff/pharmacy/suppliers: the suppliers (forwards the search, the filter and the page). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of FORWARDED) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({ method: 'GET', path: '/pharmacy/suppliers', query });
}

/** POST /api/staff/pharmacy/suppliers: add a supplier. */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/pharmacy/suppliers');
}
