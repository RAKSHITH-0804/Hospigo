import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string; branchId: string }> };

/** PUT /api/staff/pharmacy/medicines/:id/branches/:branchId: switch a medicine on or off for one branch. */
export async function PUT(request: Request, context: Context) {
  const { id, branchId } = await context.params;
  return proxyOpdWrite(
    request,
    'PUT',
    `/pharmacy/medicines/${encodeURIComponent(id)}/branches/${encodeURIComponent(branchId)}`,
  );
}
