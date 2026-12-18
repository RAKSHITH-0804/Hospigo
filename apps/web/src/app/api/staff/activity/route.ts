import { staffRoute } from '@/lib/auth/staff-route';

const KEYS = ['user', 'role', 'module', 'type', 'result', 'branch', 'from', 'to', 'q', 'cursor'];

/** GET /api/staff/activity: a page of the hospital's activity log (the API checks the permission and the scope). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of KEYS) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({ method: 'GET', path: '/activity', query });
}
