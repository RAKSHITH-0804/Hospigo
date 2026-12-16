import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

const FORWARDED = ['q', 'kind', 'active', 'low', 'page', 'pageSize'] as const;

/** GET /api/staff/radiology/consumables: contrast and film of the active branch. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of FORWARDED) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({ method: 'GET', path: '/radiology/consumables', query });
}

/** POST /api/staff/radiology/consumables: add an item. */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/radiology/consumables');
}
