import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/pharmacy/stock/receipts/:id: one receipt with its lines. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({ method: 'GET', path: `/pharmacy/stock/receipts/${encodeURIComponent(id)}` });
}
