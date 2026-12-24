import { NextResponse } from 'next/server';
import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string; batch: string; action: string }> };
const ACTIONS = ['approve', 'post', 'cancel', 'credentials'];

/** POST .../imports/:batch/:action: approve, post or cancel a batch (the API decides who may). */
export async function POST(request: Request, context: Context) {
  const { id, batch, action } = await context.params;
  if (!ACTIONS.includes(action)) {
    return NextResponse.json(
      { code: 'UNKNOWN' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return proxyOpdWrite(
    request,
    'POST',
    `/indigo/hospitals/${encodeURIComponent(id)}/imports/${encodeURIComponent(batch)}/${action}`,
  );
}
