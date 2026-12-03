import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';

const copy = staffCopy.pharmacy.medicines.errors;

/** The calm sentence for a refused change of the medicine list. Never shows upstream text. */
export function pharmacyErrorMessage(error: PatientsApiError): string {
  if (error.status === 404 && error.code === 'PHARMACY_NOT_FOUND') {
    return copy.notFound;
  }
  if (error.code === 'PHARMACY_INVALID') {
    return (error.reason ? copy.reasons[error.reason] : undefined) ?? copy.fallback;
  }
  if (error.code === 'PHARMACY_CONFLICT') {
    return (error.reason ? copy.conflicts[error.reason] : undefined) ?? copy.conflictFallback;
  }
  if (error.code === 'PHARMACY_FORBIDDEN') {
    return copy.forbiddenBranch;
  }
  if (error.status === 400) {
    return copy.fallback;
  }
  return errorMessageFor(error.code);
}
