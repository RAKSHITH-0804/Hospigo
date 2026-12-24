import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/radiology/studies/:id: one scan with the contrast and film used. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({ method: 'GET', path: `/radiology/studies/${encodeURIComponent(id)}` });
}
