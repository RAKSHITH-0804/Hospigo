import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/indigo/hospitals/:id/imports: the upload batches of that hospital (page and pageSize). */
export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of ['page', 'pageSize'] as const) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({
    method: 'GET',
    path: `/indigo/hospitals/${encodeURIComponent(id)}/imports`,
    query,
  });
}
