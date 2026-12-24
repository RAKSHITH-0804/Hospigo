import { NextResponse } from 'next/server';
import { radiologyReportConfig } from '@/config/radiology-reports';
import { assertOrigin } from '@/lib/auth/http';
import { staffRoute } from '@/lib/auth/staff-route';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;
const refuse = (status: number, reason?: string) =>
  NextResponse.json(
    reason ? { code: 'RADIOLOGY_INVALID', field: 'file', reason } : { code: 'UNKNOWN' },
    { status, headers: NO_STORE },
  );

/**
 * The shared body of the report upload routes: same-origin check, a multipart form with one file in the field "file"
 * (and, for a replacement, one text field "reason"), a size check BEFORE the body is read, then the branch-guarded staff
 * call. Only those two fields are passed on. The API reads the real bytes and decides everything else (permission,
 * type, size, the step of the scan).
 */
export async function proxyReportUpload(
  request: Request,
  path: string,
  method: 'POST' | 'PUT',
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
  if (length > radiologyReportConfig.bffMaxBodyBytes) {
    return refuse(400, 'TOO_BIG');
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return refuse(400);
  }
  const file = form.get('file');
  const reason = form.get('reason');
  if (!(file instanceof File)) {
    return refuse(400, 'REQUIRED');
  }
  const clean = new FormData();
  if (typeof reason === 'string') {
    clean.append('reason', reason);
  }
  clean.append('file', file, file.name);
  return staffRoute({ method, request, path, form: clean });
}
