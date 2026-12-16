import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/radiology/orders/pending: scans ordered by doctors and not yet billed. */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/radiology/orders/pending' });
}
