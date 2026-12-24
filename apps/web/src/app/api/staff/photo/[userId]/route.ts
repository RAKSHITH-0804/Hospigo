import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { photoConfig } from '@/config/photo';
import { sessionConfig } from '@/config/session';
import { callStaffApi } from '@/lib/auth/staff-api';

type Context = { params: Promise<{ userId: string }> };

const SAFE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Content-Disposition': 'inline',
} as const;

/**
 * GET: a profile photo for an <img>. The browser sends only its cookie; the access token is added
 * here and never reaches the browser. The API decides who may see it (the same hospital only, or
 * HQ people only). Only JPEG and PNG are ever passed on, with their own type. Private, never shared.
 */
export async function GET(_request: Request, context: Context) {
  const jar = await cookies();
  if (!jar.get(sessionConfig.cookieAccessName)?.value) {
    return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
  }
  const { userId } = await context.params;
  const result = await callStaffApi<ArrayBuffer>(`/account/photo/${encodeURIComponent(userId)}`, {
    method: 'GET',
    raw: true,
  });
  if (!result.ok) {
    const known = result.status === 401 || result.status === 403 || result.status === 404;
    return NextResponse.json(
      { code: known ? 'NOT_AVAILABLE' : 'UNAVAILABLE' },
      { status: known ? result.status : 502 },
    );
  }
  const type = (result.contentType ?? '').split(';')[0]!.trim().toLowerCase();
  if (!(photoConfig.shownTypes as readonly string[]).includes(type)) {
    return NextResponse.json({ code: 'UNKNOWN' }, { status: 502 });
  }
  return new NextResponse(result.data, {
    status: 200,
    headers: {
      ...SAFE_HEADERS,
      'Content-Type': type,
      'Cache-Control': `private, max-age=${photoConfig.cacheSeconds}`,
    },
  });
}
