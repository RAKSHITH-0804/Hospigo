import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

const FORWARDED = [
  'q',
  'active',
  'schedule',
  'branchId',
  'branchEnabled',
  'page',
  'pageSize',
] as const;

/** GET /api/staff/pharmacy/medicines: the medicines (forwards the search, the filters and the page). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of FORWARDED) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({ method: 'GET', path: '/pharmacy/medicines', query });
}

/** POST /api/staff/pharmacy/medicines: add a medicine. */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/pharmacy/medicines');
}
