import { NextResponse } from 'next/server';
import { HQ_IMPORT_TYPES } from '@/lib/imports/types';
import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string; type: string }> };

/** GET .../imports/templates/:type: the sample Excel file of one list (master lists only). */
export async function GET(_request: Request, context: Context) {
  const { id, type } = await context.params;
  if (!(HQ_IMPORT_TYPES as readonly string[]).includes(type)) {
    return NextResponse.json(
      { code: 'UNKNOWN' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return staffRoute({
    method: 'GET',
    path: `/indigo/hospitals/${encodeURIComponent(id)}/imports/templates/${type}`,
    download: {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: `${type.toLowerCase()}-template.xlsx`,
    },
  });
}
