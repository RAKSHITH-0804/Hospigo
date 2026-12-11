import { rateLimitMessage } from './errors';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';

const copy = staffCopy.pharmacy.suppliers.errors;

/** The calm sentence for a refused change of the supplier list. Never shows upstream text. */
export function supplierErrorMessage(error: PatientsApiError): string {
  const limited = rateLimitMessage(error);
  if (limited) return limited;
  if (error.status === 404 && error.code === 'PHARMACY_NOT_FOUND') {
    return copy.notFound;
  }
  if (error.code === 'PHARMACY_INVALID') {
    return (error.reason ? copy.reasons[error.reason] : undefined) ?? copy.fallback;
  }
  if (error.code === 'PHARMACY_CONFLICT') {
    return (error.reason ? copy.conflicts[error.reason] : undefined) ?? copy.conflictFallback;
  }
  if (error.status === 400) {
    return copy.fallback;
  }
  return errorMessageFor(error.code);
}
