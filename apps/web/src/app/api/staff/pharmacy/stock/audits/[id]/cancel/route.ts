import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string }> };

/** POST /api/staff/pharmacy/stock/audits/:id/cancel: cancel an open audit (the API checks the permission). */
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'POST', `/pharmacy/stock/audits/${encodeURIComponent(id)}/cancel`);
}
