import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/radiology/visits/:id/studies: the scans of one visit with the current report of each. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({
    method: 'GET',
    path: `/radiology/visits/${encodeURIComponent(id)}/studies`,
  });
}
