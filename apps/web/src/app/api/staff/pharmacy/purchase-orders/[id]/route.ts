import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/pharmacy/purchase-orders/:id: one order with its lines and receipts. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({
    method: 'GET',
    path: `/pharmacy/purchase-orders/${encodeURIComponent(id)}`,
  });
}

/** PUT /api/staff/pharmacy/purchase-orders/:id: change a draft order. */
export async function PUT(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'PUT', `/pharmacy/purchase-orders/${encodeURIComponent(id)}`);
}
