import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/pharmacy/medicines/:id/supplier-prices: what each supplier charged (the API checks the permission). */
export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of ['supplierId', 'page'] as const) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') query[key] = value;
  }
  return staffRoute({
    method: 'GET',
    path: `/pharmacy/medicines/${encodeURIComponent(id)}/supplier-prices`,
    query,
  });
}
