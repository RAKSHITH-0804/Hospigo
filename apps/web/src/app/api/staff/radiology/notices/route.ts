import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/radiology/notices: the doctor's unseen "New scan report" notices (a count and the visits). */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/radiology/notices' });
}
