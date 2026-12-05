import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ itemId: string }> };

/** PUT /api/staff/pharmacy/prescriptions/lines/:itemId/state: mark a line (the API checks the permission). */
export async function PUT(request: Request, context: Context) {
  const { itemId } = await context.params;
  return proxyOpdWrite(
    request,
    'PUT',
    `/pharmacy/prescriptions/lines/${encodeURIComponent(itemId)}/state`,
  );
}
