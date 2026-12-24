import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/activity/filters: what the activity log may be filtered by, within my scope. */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/activity/filters' });
}
