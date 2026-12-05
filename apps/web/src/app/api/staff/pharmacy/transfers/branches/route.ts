import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/pharmacy/transfers/branches: the other branches that can receive a transfer. */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/pharmacy/transfers/branches' });
}
