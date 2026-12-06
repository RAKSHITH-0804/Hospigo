import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

/** GET /api/staff/pharmacy/stock/supplier-returns: the supplier returns of this branch. */
export async function GET(request: Request) {
  const page = new URL(request.url).searchParams.get('page');
  return staffRoute({
    method: 'GET',
    path: '/pharmacy/stock/supplier-returns',
    query: page ? { page } : {},
  });
}

/** POST /api/staff/pharmacy/stock/supplier-returns: return batches to a supplier. */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/pharmacy/stock/supplier-returns');
}
