import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';

const copy = staffCopy.radiology.errors;

/** The calm sentence for a refused Radiology change. Never shows upstream text. */
export function radiologyErrorMessage(error: PatientsApiError): string {
  if (error.status === 404 && error.code === 'RADIOLOGY_NOT_FOUND') {
    return copy.notFound;
  }
  if (error.code === 'RADIOLOGY_INVALID') {
    return (error.reason ? copy.reasons[error.reason] : undefined) ?? copy.fallback;
  }
  if (error.code === 'RADIOLOGY_CONFLICT') {
    return (error.reason ? copy.conflicts[error.reason] : undefined) ?? copy.conflictFallback;
  }
  if (error.code === 'ITEM_INACTIVE' || error.reason === 'ITEM_INACTIVE') {
    return copy.conflicts.ITEM_INACTIVE ?? copy.conflictFallback;
  }
  if (error.status === 400) {
    return copy.fallback;
  }
  return errorMessageFor(error.code);
}
