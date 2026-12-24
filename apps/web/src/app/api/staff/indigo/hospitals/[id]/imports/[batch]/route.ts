import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string; batch: string }> };

/** GET .../imports/:batch: one batch and its status. */
export async function GET(_request: Request, context: Context) {
  const { id, batch } = await context.params;
  return staffRoute({
    method: 'GET',
    path: `/indigo/hospitals/${encodeURIComponent(id)}/imports/${encodeURIComponent(batch)}`,
  });
}
