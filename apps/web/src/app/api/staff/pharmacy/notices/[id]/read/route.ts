import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string }> };

/** POST /api/staff/pharmacy/notices/:id/read: mark a notice read. */
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'POST', `/pharmacy/notices/${encodeURIComponent(id)}/read`);
}
