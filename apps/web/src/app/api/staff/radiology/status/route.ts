import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/radiology/status: the read-only scan status list of the active branch (chips, search, doctor, sort, page). */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query: Record<string, string> = {};
  for (const key of ['status', 'q', 'doctorId', 'sort', 'page', 'pageSize']) {
    const value = params.get(key);
    if (value) query[key] = value;
  }
  return staffRoute({ method: 'GET', path: '/radiology/status', query });
}
