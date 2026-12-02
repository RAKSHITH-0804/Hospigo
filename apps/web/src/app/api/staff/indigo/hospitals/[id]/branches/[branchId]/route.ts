import { proxyOpdWrite } from '@/lib/opd/route-write';

type Params = { params: Promise<{ id: string; branchId: string }> };

/** PATCH /api/staff/indigo/hospitals/:id/branches/:branchId: edit or switch off/on. */
export async function PATCH(request: Request, context: Params) {
  const { id, branchId } = await context.params;
  return proxyOpdWrite(
    request,
    'PATCH',
    `/indigo/hospitals/${encodeURIComponent(id)}/branches/${encodeURIComponent(branchId)}`,
  );
}
