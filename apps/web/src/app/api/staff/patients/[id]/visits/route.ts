import { staffRoute } from '@/lib/auth/staff-route';

type Params = { params: Promise<{ id: string }> };

/** GET /api/staff/patients/:id/visits: the visits of one patient, newest first (the Patients list prints the last one). */
export async function GET(request: Request, context: Params) {
  const { id } = await context.params;
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of ['page', 'pageSize'] as const) {
    const value = url.searchParams.get(key);
    if (value !== null && /^\d{1,3}$/.test(value)) {
      query[key] = value;
    }
  }
  return staffRoute({
    method: 'GET',
    path: `/patients/${encodeURIComponent(id)}/visits`,
    query,
  });
}
