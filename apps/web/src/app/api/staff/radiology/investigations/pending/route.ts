import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/radiology/investigations/pending: lab tests and scans ordered by doctors and not yet billed. */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/radiology/investigations/pending' });
}
