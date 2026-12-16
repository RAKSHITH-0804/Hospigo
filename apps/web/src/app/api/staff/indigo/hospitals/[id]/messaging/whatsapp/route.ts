import { NextResponse } from 'next/server';
import { assertOrigin } from '@/lib/auth/http';
import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

type Params = { params: Promise<{ id: string }> };

const pathOf = (id: string): string =>
  `/indigo/hospitals/${encodeURIComponent(id)}/messaging/whatsapp`;

/** GET /api/staff/indigo/hospitals/:id/messaging/whatsapp: whether the hospital's own WhatsApp number works (never a secret). */
export async function GET(_request: Request, context: Params) {
  const { id } = await context.params;
  return staffRoute({ method: 'GET', path: pathOf(id) });
}

/** PUT: set or change the number, credentials and on/off (Indigo only; the API checks the permission). */
export async function PUT(request: Request, context: Params) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'PUT', pathOf(id));
}

/** DELETE: remove the number and its credentials. */
export async function DELETE(request: Request, context: Params) {
  const originError = assertOrigin(request);
  if (originError) {
    return originError as NextResponse;
  }
  const { id } = await context.params;
  return staffRoute({ method: 'DELETE', request, path: pathOf(id) });
}
