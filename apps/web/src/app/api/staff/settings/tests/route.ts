import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/settings/tests: the tests with their category (forwards q, category, page, pageSize). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of ['q', 'category', 'page', 'pageSize'] as const) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({ method: 'GET', path: '/settings/tests', query });
}
