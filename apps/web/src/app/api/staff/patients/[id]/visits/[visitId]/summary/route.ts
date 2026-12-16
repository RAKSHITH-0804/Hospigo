import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string; visitId: string }> };

/** GET /api/staff/patients/:id/visits/:visitId/summary: the read-only summary of one completed visit (every read is audited). */
export async function GET(_request: Request, context: Context) {
  const { id, visitId } = await context.params;
  return staffRoute({
    method: 'GET',
    path: `/patients/${encodeURIComponent(id)}/visits/${encodeURIComponent(visitId)}/summary`,
  });
}
