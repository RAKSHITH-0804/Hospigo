import type { FieldErrors } from '@/components/ui/field-errors';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';

/** The words for a refusal of the Inpatient API. Upstream text is never shown. */
export function ipdErrorMessage(error: PatientsApiError): string {
  const copy = staffCopy.ipd.errors;
  if (error.status === 404 && error.code === 'IPD_NOT_FOUND') return copy.notFound;
  if (error.status === 403 && error.code === 'BRANCH_SCOPE_FORBIDDEN') return copy.everyBranch;
  if (error.code === 'IPD_FORBIDDEN') {
    return (error.reason ? copy.conflicts[error.reason] : undefined) ?? copy.fallback;
  }
  if (error.code === 'IPD_INVALID' || error.code === 'IPD_CONFLICT') {
    const map = error.code === 'IPD_INVALID' ? copy.reasons : copy.conflicts;
    const line = (error.reason ? map[error.reason] : undefined) ?? copy.fallback;
    // the hospital's own number of days, sent with a date that is too far back
    return line.replace('{maxDays}', String(error.maxDays ?? ''));
  }
  return error.status === 400 ? copy.fallback : errorMessageFor(error.code);
}

/** By the API's field name: the form's field, and the line under it when it was left empty. */
export type FieldMap = Readonly<Record<string, readonly [field: string, needed: string]>>;
/** By refusal reason, for a conflict that is about one field: the field and its line. */
export type ConflictMap = Readonly<Record<string, readonly [field: string, line: string]>>;

/** The field a refusal is about, with the short line for it; nothing when it is about the whole form. */
export function ipdFieldErrors(
  error: PatientsApiError,
  fields: FieldMap,
  conflicts: ConflictMap = {},
): FieldErrors {
  if (error.code === 'IPD_INVALID' && error.field) {
    const hit = Object.prototype.hasOwnProperty.call(fields, error.field)
      ? fields[error.field]
      : undefined;
    if (!hit) return {};
    return { [hit[0]]: error.reason === 'REQUIRED' ? hit[1] : ipdErrorMessage(error) };
  }
  if (error.code === 'IPD_CONFLICT' && error.reason) {
    const hit = Object.prototype.hasOwnProperty.call(conflicts, error.reason)
      ? conflicts[error.reason]
      : undefined;
    if (hit) return { [hit[0]]: hit[1] };
  }
  return {};
}
