import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET .../imports/readiness: what the hospital already holds of each list (counts only). */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({
    method: 'GET',
    path: `/indigo/hospitals/${encodeURIComponent(id)}/imports/readiness`,
  });
}
