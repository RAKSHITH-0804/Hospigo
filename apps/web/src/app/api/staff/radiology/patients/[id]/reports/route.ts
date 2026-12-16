import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/radiology/patients/:id/reports: the scans and reports of one patient (the Reports tab; page, pageSize). */
export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  const params = new URL(request.url).searchParams;
  const query: Record<string, string> = {};
  for (const key of ['page', 'pageSize']) {
    const value = params.get(key);
    if (value) query[key] = value;
  }
  return staffRoute({
    method: 'GET',
    path: `/radiology/patients/${encodeURIComponent(id)}/reports`,
    query,
  });
}
