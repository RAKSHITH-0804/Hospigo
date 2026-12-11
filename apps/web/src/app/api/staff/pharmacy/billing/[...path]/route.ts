import { NextResponse } from 'next/server';
import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';
import {
  billingQueryOf,
  matchBillingRoute,
  type BillingMethod,
} from '@/lib/pharmacy/billing-routes';

type Ctx = { params: Promise<{ path: string[] }> };
const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/**
 * The Pharmacy billing screens call here. One handler, one allow-list (lib/pharmacy/billing-routes.ts): anything not on
 * the list is a 404 and never reaches the API. Writes keep the same-origin and JSON checks and the stale-tab branch guard
 * of every other staff write; reads forward only the allowed query keys. JSON errors only, never a redirect.
 */
async function handle(request: Request, ctx: Ctx, method: BillingMethod): Promise<NextResponse> {
  const { path } = await ctx.params;
  const hit = matchBillingRoute(method, path);
  if (!hit) return NextResponse.json({ code: 'NOT_FOUND' }, { status: 404, headers: NO_STORE });
  if (method === 'GET') {
    return staffRoute({
      method: 'GET',
      path: hit.apiPath,
      query: billingQueryOf(request.url),
      ...(hit.download ? { download: hit.download } : {}),
    });
  }
  return proxyOpdWrite(request, method, hit.apiPath);
}

export const GET = (request: Request, ctx: Ctx) => handle(request, ctx, 'GET');
export const POST = (request: Request, ctx: Ctx) => handle(request, ctx, 'POST');
export const PUT = (request: Request, ctx: Ctx) => handle(request, ctx, 'PUT');
export const PATCH = (request: Request, ctx: Ctx) => handle(request, ctx, 'PATCH');
