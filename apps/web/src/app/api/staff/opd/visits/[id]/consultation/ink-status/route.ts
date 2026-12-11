import { staffRoute } from '@/lib/auth/staff-route';
import { visitPathOf, type VisitRouteContext } from '@/lib/opd/route-write';

/** GET /api/staff/opd/visits/:id/consultation/ink-status: where the conversion of the pen writing stands (no strokes). */
export async function GET(_request: Request, context: VisitRouteContext) {
  return staffRoute({
    method: 'GET',
    path: await visitPathOf(context, '/consultation/ink-status'),
  });
}
