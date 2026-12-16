import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/radiology/home: the dashboard blocks the person may see. */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/radiology/home' });
}
