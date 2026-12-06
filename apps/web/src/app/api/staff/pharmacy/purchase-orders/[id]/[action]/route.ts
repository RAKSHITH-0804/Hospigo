import { NextResponse } from 'next/server';
import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string; action: string }> };

const ACTIONS = ['send', 'approve', 'reject', 'cancel', 'close', 'receive'];

/**
 * POST /api/staff/pharmacy/purchase-orders/:id/:action: send, approve, reject, cancel, close or receive against an
 * order. Only these words pass; the API checks the permission and the status of the order.
 */
export async function POST(request: Request, context: Context) {
  const { id, action } = await context.params;
  if (!ACTIONS.includes(action)) {
    return NextResponse.json(
      { code: 'UNKNOWN' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return proxyOpdWrite(
    request,
    'POST',
    `/pharmacy/purchase-orders/${encodeURIComponent(id)}/${action}`,
  );
}
