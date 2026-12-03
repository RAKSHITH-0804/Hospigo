import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/pharmacy/stock/batches/:id: one batch with its history. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({ method: 'GET', path: `/pharmacy/stock/batches/${encodeURIComponent(id)}` });
}
