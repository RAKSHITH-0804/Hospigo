import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/pharmacy/transfers/:id: one transfer (only for the two branches; the API decides). */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({ method: 'GET', path: `/pharmacy/transfers/${encodeURIComponent(id)}` });
}
