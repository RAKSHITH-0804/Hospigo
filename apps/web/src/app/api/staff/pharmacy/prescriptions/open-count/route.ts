import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/pharmacy/prescriptions/open-count: how many prescriptions are open (the menu badge). */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/pharmacy/prescriptions/open-count' });
}
