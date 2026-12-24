import { branchSwitchConfig } from '@/config/branch-switch';
import { getClientActiveBranch, refreshSessionOnce } from '@/lib/auth/client-session';
import type { PatientsApiResult } from '@/lib/patients/client';
import { RADIOLOGY_ROUTES, type ReportSavedResponse } from './types';

/**
 * Sends one report file (and, for a replacement, the written reason) to the route handler. The browser adds the multipart
 * boundary itself; the access token never reaches the browser. After a quiet session refresh it retries once.
 */
async function sendOnce(
  studyId: string,
  file: File,
  reason: string | null,
  retried: boolean,
): Promise<PatientsApiResult<ReportSavedResponse>> {
  const form = new FormData();
  if (reason !== null) {
    form.append('reason', reason);
  }
  form.append('file', file, file.name);
  const headers: Record<string, string> = { Accept: 'application/json' };
  const branchId = getClientActiveBranch();
  if (branchId) {
    headers[branchSwitchConfig.headerName] = branchId;
  }
  let result: PatientsApiResult<ReportSavedResponse>;
  try {
    const response = await fetch(
      `${RADIOLOGY_ROUTES.studies}/${encodeURIComponent(studyId)}/report`,
      {
        method: reason === null ? 'POST' : 'PUT',
        credentials: 'include',
        cache: 'no-store',
        headers,
        body: form,
      },
    );
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }
    if (response.ok) {
      return { ok: true, data: json as ReportSavedResponse };
    }
    const record = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
    result = {
      ok: false,
      status: response.status,
      code: typeof record.code === 'string' ? record.code : 'UNKNOWN',
      reason: typeof record.reason === 'string' ? record.reason : undefined,
      field: typeof record.field === 'string' ? record.field : undefined,
    };
  } catch {
    return { ok: false, status: 0, code: 'UNAVAILABLE' };
  }
  const expired = result.code === 'SESSION_EXPIRED' || result.code === 'UNAUTHORIZED';
  if (retried || result.status !== 401 || !expired) {
    return result;
  }
  if (!(await refreshSessionOnce())) {
    return { ...result, code: 'SESSION_EXPIRED' };
  }
  return sendOnce(studyId, file, reason, true);
}

/** The first report of a finished scan. */
export const uploadReport = (studyId: string, file: File) => sendOnce(studyId, file, null, false);

/** A new version of the report (radiologist only); the reason is written down. */
export const replaceReport = (studyId: string, file: File, reason: string) =>
  sendOnce(studyId, file, reason.trim(), false);
