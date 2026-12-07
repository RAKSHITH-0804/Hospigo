import { rateLimitMessage } from './errors';
import { staffCopy } from '@/config/staff-copy';
import type { PatientsApiError } from '@/lib/patients/client';
import { errorMessageFor } from '@/lib/patients/client';
import type { RxLineStatus, RxMark, RxStatus } from './rx-types';

const copy = staffCopy.pharmacy.rx;

/** "Expires today", "Expires tomorrow", "Expires in 3 days" or "Expired" (the API counts the hospital days). */
export function expiresText(days: number): string {
  if (days < 0) return copy.expires.expired;
  if (days === 0) return copy.expires.today;
  if (days === 1) return copy.expires.tomorrow;
  return copy.expires.days.replace('{n}', String(days));
}

/** The marks a person may still make on a line (never on a given line, never after expiry). */
export function marksFor(status: RxLineStatus, prescription: RxStatus): RxMark[] {
  if (
    prescription === 'EXPIRED' ||
    status === 'GIVEN' ||
    status === 'PARTLY_GIVEN' ||
    status === 'EXPIRED'
  ) {
    return [];
  }
  if (status === 'PENDING') return ['NOT_TAKEN', 'BOUGHT_OUTSIDE'];
  if (status === 'NOT_TAKEN') return ['BOUGHT_OUTSIDE', 'PENDING'];
  return ['NOT_TAKEN', 'PENDING'];
}

/** The calm sentence for a refused request. Never shows upstream text. */
export function rxErrorMessage(error: PatientsApiError): string {
  const limited = rateLimitMessage(error);
  if (limited) return limited;
  if (error.status === 404 && error.code === 'PHARMACY_NOT_FOUND') return copy.errors.notFound;
  if (error.code === 'PHARMACY_INVALID') {
    return (error.reason ? copy.errors.reasons[error.reason] : undefined) ?? copy.errors.fallback;
  }
  if (error.code === 'PHARMACY_CONFLICT') {
    return (error.reason ? copy.errors.conflicts[error.reason] : undefined) ?? copy.errors.fallback;
  }
  return errorMessageFor(error.code);
}
