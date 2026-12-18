import { staffRoute } from '@/lib/auth/staff-route';

const KEYS = ['hospital', 'user', 'role', 'module', 'type', 'result', 'from', 'to', 'q', 'cursor'];

/** GET /api/staff/indigo/activity: a page of the HQ activity log (HQ Admin only; the API decides). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of KEYS) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({ method: 'GET', path: '/indigo/activity', query });
}
