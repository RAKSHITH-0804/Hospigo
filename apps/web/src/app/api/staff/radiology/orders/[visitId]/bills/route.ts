import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ visitId: string }> };

/** POST /api/staff/radiology/orders/:visitId/bills: bill the scans and take the payment (one bill, one receipt). */
export async function POST(request: Request, context: Context) {
  const { visitId } = await context.params;
  return proxyOpdWrite(request, 'POST', `/radiology/orders/${encodeURIComponent(visitId)}/bills`);
}
