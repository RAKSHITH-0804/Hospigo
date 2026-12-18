import { NextResponse } from 'next/server';
import { imageUploadConfig } from '@/config/images';
import { assertOrigin } from '@/lib/auth/http';
import { staffRoute } from '@/lib/auth/staff-route';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;
const refuse = (status: number, reason?: string) =>
  NextResponse.json(
    reason ? { code: 'SETTINGS_INVALID', field: 'file', reason } : { code: 'UNKNOWN' },
    { status, headers: NO_STORE },
  );

/**
 * The shared body of the picture upload routes: same-origin check, a multipart form with exactly one
 * file in the field "file", a size check BEFORE the body is read, then the branch-guarded staff call.
 * Only the file is passed on (nothing else from the browser form). The API looks at the real bytes
 * and decides everything else (permission, type, size, doctor).
 */
export async function proxyPictureUpload(
  request: Request,
  path: string,
  options: {
    method?: 'PUT' | 'POST';
    query?: Record<string, string>;
    maxBodyBytes?: number;
  } = {},
): Promise<NextResponse> {
  const originError = assertOrigin(request);
  if (originError) {
    return originError;
  }
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!type.startsWith('multipart/form-data')) {
    return refuse(415);
  }
  const length = Number(request.headers.get('content-length'));
  if (!Number.isFinite(length) || length <= 0) {
    return refuse(400, 'REQUIRED');
  }
  if (length > (options.maxBodyBytes ?? imageUploadConfig.bffMaxBodyBytes)) {
    return refuse(400, 'TOO_BIG');
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return refuse(400);
  }
  const entries = [...form.entries()];
  const file = entries.length === 1 && entries[0]![0] === 'file' ? entries[0]![1] : null;
  if (!(file instanceof File)) {
    return refuse(400, 'REQUIRED');
  }
  const clean = new FormData();
  clean.append('file', file, 'picture');
  return staffRoute({
    method: options.method ?? 'PUT',
    request,
    path,
    query: options.query,
    form: clean,
  });
}
