import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

/** GET /api/staff/radiology/settings: the Radiology settings of the hospital. */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/radiology/settings' });
}

/** PUT /api/staff/radiology/settings: turn "send reports automatically" on or off (the API checks the permission). */
export async function PUT(request: Request) {
  return proxyOpdWrite(request, 'PUT', '/radiology/settings');
}
