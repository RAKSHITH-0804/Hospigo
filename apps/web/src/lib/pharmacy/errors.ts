import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';

const copy = staffCopy.pharmacy.medicines.errors;

/**
 * The clear sentence for a request refused for being too fast (HTTP 429, with how long to wait), or null when the
 * error is something else. Every Pharmacy error mapper asks this first, so no screen shows a bare "unknown error".
 */
export function rateLimitMessage(error: PatientsApiError): string | null {
  if (error.status !== 429 && error.code !== 'PHARMACY_RATE_LIMITED') return null;
  const seconds = error.retryAfterSec;
  return typeof seconds === 'number' && seconds > 0
    ? staffCopy.pharmacy.rateLimited.replace('{seconds}', String(seconds))
    : staffCopy.pharmacy.rateLimitedNoTime;
}

/** The calm sentence for a refused change of the medicine list. Never shows upstream text. */
export function pharmacyErrorMessage(error: PatientsApiError): string {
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
  if (error.code === 'PHARMACY_FORBIDDEN') {
    return copy.forbiddenBranch;
  }
  if (error.status === 400) {
    return copy.fallback;
  }
  return errorMessageFor(error.code);
}
