import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string }> };

/** POST /api/staff/pharmacy/transfers/:id/receive: the receiving branch confirms what arrived. */
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'POST', `/pharmacy/transfers/${encodeURIComponent(id)}/receive`);
}
