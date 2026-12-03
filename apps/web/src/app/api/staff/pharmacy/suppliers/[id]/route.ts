import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string }> };

/** PUT /api/staff/pharmacy/suppliers/:id: change a supplier or switch it off or on. */
export async function PUT(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'PUT', `/pharmacy/suppliers/${encodeURIComponent(id)}`);
}
