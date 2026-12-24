import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { radiologyReportConfig } from '@/config/radiology-reports';
import { sessionConfig } from '@/config/session';
import { callStaffApi } from '@/lib/auth/staff-api';

type Context = { params: Promise<{ id: string }> };

/**
 * GET /api/staff/radiology/reports/:id/file: a report file. The browser sends only its cookie; the access token is
 * added here and never reaches the browser (no token in any address). The API decides who may open it and logs every
 * opening. Only a PDF or a Word file is ever passed on, with its own type: a PDF opens in the browser, a Word file
 * downloads. The bytes are never run or sniffed as anything else.
 */
export async function GET(_request: Request, context: Context) {
  const jar = await cookies();
  if (!jar.get(sessionConfig.cookieAccessName)?.value) {
    return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
  }
  const { id } = await context.params;
  const result = await callStaffApi<ArrayBuffer>(
    `/radiology/reports/${encodeURIComponent(id)}/file`,
    {
      method: 'GET',
      raw: true,
    },
  );
  if (!result.ok) {
    const known = result.status === 401 || result.status === 403 || result.status === 404;
    const status = known ? result.status : 502;
    return NextResponse.json({ code: known ? 'NOT_AVAILABLE' : 'UNAVAILABLE' }, { status });
  }
  const type = (result.contentType ?? '').split(';')[0]!.trim().toLowerCase();
  const shown = (
    radiologyReportConfig.shownTypes as Record<string, { extension: string; inline: boolean }>
  )[type];
  if (!shown) {
    return NextResponse.json({ code: 'UNKNOWN' }, { status: 502 });
  }
  return new NextResponse(result.data, {
    status: 200,
    headers: {
      'Content-Type': type,
      'Content-Disposition': `${shown.inline ? 'inline' : 'attachment'}; filename="radiology-report.${shown.extension}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
