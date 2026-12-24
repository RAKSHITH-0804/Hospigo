import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/radiology/studies: the paid scans of the active branch (status, search, page). */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query: Record<string, string> = {};
  for (const key of ['status', 'q', 'sort', 'page', 'pageSize']) {
    const value = params.get(key);
    if (value) query[key] = value;
  }
  return staffRoute({ method: 'GET', path: '/radiology/studies', query });
}
