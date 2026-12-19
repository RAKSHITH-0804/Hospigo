import { proxyOpdWrite } from '@/lib/opd/route-write';

type Params = { params: Promise<{ id: string }> };

/** PUT /api/staff/indigo/employees/:id/email: proxied to the API (an HQ Admin only; the API decides). */
export async function PUT(request: Request, context: Params) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'PUT', `/indigo/employees/${encodeURIComponent(id)}/email`);
}
