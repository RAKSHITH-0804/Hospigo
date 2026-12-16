import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/radiology/studies/:id/reports: the versions of the report of a scan. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({
    method: 'GET',
    path: `/radiology/studies/${encodeURIComponent(id)}/reports`,
  });
}
