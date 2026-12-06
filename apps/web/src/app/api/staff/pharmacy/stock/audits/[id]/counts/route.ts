import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string }> };

/** PUT /api/staff/pharmacy/stock/audits/:id/counts: enter the counted quantities (the API checks the permission). */
export async function PUT(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'PUT', `/pharmacy/stock/audits/${encodeURIComponent(id)}/counts`);
}
