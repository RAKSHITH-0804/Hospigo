import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

const FORWARDED = ['q', 'modality', 'active', 'page', 'pageSize'] as const;

/** GET /api/staff/radiology/scans: the scans (forwards the search, the filters and the page). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of FORWARDED) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({ method: 'GET', path: '/radiology/scans', query });
}

/** POST /api/staff/radiology/scans: add a scan. */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/radiology/scans');
}
