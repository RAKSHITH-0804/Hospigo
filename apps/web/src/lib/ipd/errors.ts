import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';

/** The words for a refusal of the Inpatient API. Upstream text is never shown. */
export function ipdErrorMessage(error: PatientsApiError): string {
  const copy = staffCopy.ipd.errors;
  if (error.status === 404 && error.code === 'IPD_NOT_FOUND') return copy.notFound;
  if (error.code === 'IPD_INVALID' || error.code === 'IPD_CONFLICT') {
    const map = error.code === 'IPD_INVALID' ? copy.reasons : copy.conflicts;
    return (error.reason ? map[error.reason] : undefined) ?? copy.fallback;
  }
  return error.status === 400 ? copy.fallback : errorMessageFor(error.code);
}
