import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/pharmacy/stock/audits/:id: one audit with its count sheet. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({ method: 'GET', path: `/pharmacy/stock/audits/${encodeURIComponent(id)}` });
}
