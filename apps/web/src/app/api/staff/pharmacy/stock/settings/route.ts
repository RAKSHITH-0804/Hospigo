import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

/** GET /api/staff/pharmacy/stock/settings: the days for "expiring soon". */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/pharmacy/stock/settings' });
}

/** PUT /api/staff/pharmacy/stock/settings: change them (the API checks the permission). */
export async function PUT(request: Request) {
  return proxyOpdWrite(request, 'PUT', '/pharmacy/stock/settings');
}
