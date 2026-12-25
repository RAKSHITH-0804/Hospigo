import { staffRoute } from '@/lib/auth/staff-route';

const FORWARDED = ['q', 'page'] as const;

/** GET /api/staff/opd/consultation-bills: the consultation bills of the branch (search and page only pass). */
export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const query = Object.fromEntries(
    FORWARDED.flatMap((key) => (search.get(key) ? [[key, search.get(key)!]] : [])),
  );
  return staffRoute({ method: 'GET', path: '/opd/consultation-bills', query });
}
