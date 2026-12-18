import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string; batch: string }> };

/** GET .../imports/:batch/rows: the rows of a batch (status, page and pageSize are passed on). */
export async function GET(request: Request, context: Context) {
  const { id, batch } = await context.params;
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of ['status', 'page', 'pageSize'] as const) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({
    method: 'GET',
    path: `/indigo/hospitals/${encodeURIComponent(id)}/imports/${encodeURIComponent(batch)}/rows`,
    query,
  });
}
