import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/radiology/reports/:id/print-data: the text of a typed report (to fill the editor). The opening is logged. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({
    method: 'GET',
    path: `/radiology/reports/${encodeURIComponent(id)}/print-data`,
  });
}
