import { penConfig } from '@/config/pen';
import { proxyOpdWrite, visitPathOf, type VisitRouteContext } from '@/lib/opd/route-write';

type InkRouteContext = { params: Promise<{ id: string; field: string }> };

/** PUT /api/staff/opd/visits/:id/consultation/ink/:field: save the pen writing of one block (strokes). */
export async function PUT(request: Request, context: InkRouteContext) {
  const { field } = await context.params;
  const path = await visitPathOf(
    context as unknown as VisitRouteContext,
    `/consultation/ink/${encodeURIComponent(field)}`,
  );
  // a block of writing is bigger than the usual 16 KB body of the other routes (the API checks 2 MB again)
  return proxyOpdWrite(request, 'PUT', path, penConfig.maxBodyBytes);
}
