import { proxyOpdWrite, visitPathOf, type VisitRouteContext } from '@/lib/opd/route-write';

type InkRouteContext = { params: Promise<{ id: string; field: string }> };

/** POST /api/staff/opd/visits/:id/consultation/ink/:field/convert: convert the saved writing again. */
export async function POST(request: Request, context: InkRouteContext) {
  const { field } = await context.params;
  const path = await visitPathOf(
    context as unknown as VisitRouteContext,
    `/consultation/ink/${encodeURIComponent(field)}/convert`,
  );
  return proxyOpdWrite(request, 'POST', path);
}
