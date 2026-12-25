import { NextResponse } from 'next/server';
import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ step: string }> };

const STEPS = ['request'];

/**
 * POST /api/staff/account/email/request: ask for the code that changes my email. The confirm step is
 * /api/auth/email-change-confirm, where the server can see the refresh cookie.
 */
export async function POST(request: Request, context: Context) {
  const { step } = await context.params;
  if (!STEPS.includes(step)) {
    return NextResponse.json(
      { code: 'UNKNOWN' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return proxyOpdWrite(request, 'POST', `/account/email/${step}`);
}
