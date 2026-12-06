import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

const FORWARDED = ['status', 'supplierId', 'q', 'page'] as const;

/** GET /api/staff/pharmacy/purchase-orders: the purchase orders of this branch. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of FORWARDED) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') query[key] = value;
  }
  return staffRoute({ method: 'GET', path: '/pharmacy/purchase-orders', query });
}

/** POST /api/staff/pharmacy/purchase-orders: create a purchase order (the API checks the permission). */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/pharmacy/purchase-orders');
}
