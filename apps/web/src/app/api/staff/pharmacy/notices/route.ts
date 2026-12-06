import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/pharmacy/notices: the notices of this branch (unread first). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of ['unread', 'page'] as const) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') query[key] = value;
  }
  return staffRoute({ method: 'GET', path: '/pharmacy/notices', query });
}
