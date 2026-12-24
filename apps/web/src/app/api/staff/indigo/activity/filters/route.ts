import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/indigo/activity/filters: the hospitals and lists the HQ log can be filtered by. */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/indigo/activity/filters' });
}
