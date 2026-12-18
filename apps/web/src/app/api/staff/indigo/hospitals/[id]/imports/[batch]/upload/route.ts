import { NextResponse } from 'next/server';
import { HQ_IMPORT_TYPES } from '@/lib/imports/types';
import { proxyListUpload } from '@/lib/imports/route-upload';

type Context = { params: Promise<{ id: string; batch: string }> };

/** POST .../imports/:type/upload: one Excel file for the hospital (the segment is the kind of list). */
export async function POST(request: Request, context: Context) {
  const { id, batch: type } = await context.params;
  if (!(HQ_IMPORT_TYPES as readonly string[]).includes(type)) {
    return NextResponse.json(
      { code: 'UNKNOWN' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return proxyListUpload(
    request,
    `/indigo/hospitals/${encodeURIComponent(id)}/imports/${type}/upload`,
  );
}
