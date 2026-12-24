import { NextResponse } from 'next/server';
import { isAllowedIpdCall } from '@/lib/ipd/routes';
import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ path: string[] }> };

const notFound = () =>
  NextResponse.json(
    { code: 'IPD_NOT_FOUND' },
    { status: 404, headers: { 'Cache-Control': 'no-store' } },
  );

/** /api/staff/ipd/...: only the listed Inpatient calls pass; the API checks permission and branch. */
export async function GET(request: Request, context: Context) {
  const call = isAllowedIpdCall('GET', (await context.params).path);
  if (!call) return notFound();
  const search = new URL(request.url).searchParams;
  const query = Object.fromEntries(
    call.query.flatMap((key) => (search.get(key) ? [[key, search.get(key)!]] : [])),
  );
  return staffRoute({ method: 'GET', path: call.path, query });
}

async function write(method: 'POST' | 'PUT', request: Request, context: Context) {
  const call = isAllowedIpdCall(method, (await context.params).path);
  return call ? proxyOpdWrite(request, method, call.path) : notFound();
}

export async function POST(request: Request, context: Context) {
  return write('POST', request, context);
}

export async function PUT(request: Request, context: Context) {
  return write('PUT', request, context);
}
