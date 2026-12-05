import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/pharmacy/prescriptions/:id: open one prescription (the API writes the view log). */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({
    method: 'GET',
    path: `/pharmacy/prescriptions/${encodeURIComponent(id)}`,
  });
}
