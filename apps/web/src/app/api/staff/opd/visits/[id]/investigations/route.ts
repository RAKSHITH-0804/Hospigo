import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite, visitPathOf, type VisitRouteContext } from '@/lib/opd/route-write';

/** GET /api/staff/opd/visits/:id/investigations: the tests of one visit (and its bills for reception). */
export async function GET(request: Request, context: VisitRouteContext) {
  const withCategory = new URL(request.url).searchParams.get('withCategory');
  return staffRoute({
    method: 'GET',
    path: await visitPathOf(context, '/investigations'),
    ...(withCategory !== null ? { query: { withCategory } } : {}),
  });
}

/** PUT /api/staff/opd/visits/:id/investigations: the doctor sets the tests of the visit. */
export async function PUT(request: Request, context: VisitRouteContext) {
  return proxyOpdWrite(request, 'PUT', await visitPathOf(context, '/investigations'));
}
