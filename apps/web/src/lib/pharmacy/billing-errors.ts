import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';
import { rateLimitMessage } from './errors';

const copy = staffCopy.pharmacy.billing.errors;

/** Fills the {placeholders} of a sentence from the small facts the API sent with the refusal. */
function fill(text: string, error: PatientsApiError): string {
  const money = (v: number | undefined) => (typeof v === 'number' ? formatPaise(v) : '');
  return text
    .replace('{available}', error.available === undefined ? '' : String(error.available))
    .replace('{expiryDate}', error.expiryDate ?? '')
    .replace('{duePaise}', money(error.duePaise))
    .replace('{limitPaise}', money(error.limitPaise))
    .replace('{outstandingPaise}', money(error.outstandingPaise))
    .replace('{refundPaise}', money(error.refundPaise))
    .replace(
      '{remainingUnits}',
      error.remainingUnits === undefined ? '' : String(error.remainingUnits),
    )
    .replace('{maxDays}', error.maxDays === undefined ? '' : String(error.maxDays));
}

/** The calm sentence for a refusal of any Pharmacy billing call. Never shows upstream text. */
export function billingErrorMessage(error: PatientsApiError): string {
  const limited = rateLimitMessage(error);
  if (limited) return limited;
  const sentence = error.reason ? copy.reasons[error.reason] : undefined;
  if (sentence) return fill(sentence, error);
  if (error.status === 404 || error.code === 'PHARMACY_NOT_FOUND') return copy.notFound;
  if (error.status === 403 || error.code === 'PHARMACY_FORBIDDEN' || error.code === 'FORBIDDEN') {
    return copy.forbidden;
  }
  if (error.code === 'UNAVAILABLE') return copy.unavailable;
  if (error.code === 'PHARMACY_CONFLICT') return copy.conflictFallback;
  if (error.status === 400 || error.code === 'PHARMACY_INVALID') return copy.fallback;
  return errorMessageFor(error.code);
}
