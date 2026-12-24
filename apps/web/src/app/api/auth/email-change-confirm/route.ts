import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { sessionConfig } from '@/config/session';
import { assertJsonContentType, assertOrigin, readJsonBody } from '@/lib/auth/http';
import { staffRoute } from '@/lib/auth/staff-route';

/**
 * POST /api/auth/email-change-confirm { code }: switch to the new email address.
 *
 * It lives under /api/auth because the refresh cookie is sent only there. The API gets that token so
 * it can keep the session that made the change and end the others. It goes from this server to the
 * API and never to the browser.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const originError = assertOrigin(request);
  if (originError) {
    return originError;
  }
  const ctError = assertJsonContentType(request);
  if (ctError) {
    return ctError;
  }
  const bodyResult = await readJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const value = bodyResult.value;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return NextResponse.json(
      { code: 'UNKNOWN' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const body: Record<string, unknown> = { ...value };
  // only the cookie counts, never something the browser sent
  delete body.refreshToken;
  const refresh = (await cookies()).get(sessionConfig.cookieRefreshName)?.value;
  if (refresh) {
    body.refreshToken = refresh;
  }
  return staffRoute({ method: 'POST', request, path: '/account/email/confirm', body });
}
