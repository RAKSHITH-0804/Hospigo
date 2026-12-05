import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/pharmacy/stock/supplier-returns/:id: one supplier return. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({
    method: 'GET',
    path: `/pharmacy/stock/supplier-returns/${encodeURIComponent(id)}`,
  });
}
