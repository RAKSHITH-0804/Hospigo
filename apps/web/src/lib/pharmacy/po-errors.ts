import { rateLimitMessage } from './errors';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';

const copy = staffCopy.pharmacy.orders.errors;

/** "lines.2.medicineId" -> 3 (the item number a person sees); null when the field is not an item. */
export function poItemOf(field: string | undefined): number | null {
  const match = /^lines\.(\d{1,3})(?:\.|$)/.exec(field ?? '');
  return match ? Number(match[1]) + 1 : null;
}

/**
 * The calm sentence for a refused purchase order request, with the item number when the refusal names one.
 * `rows` maps the number the API counted back to the row of the form (rows left blank are not sent).
 */
export function poErrorMessage(error: PatientsApiError, rows?: readonly number[]): string {
  const limited = rateLimitMessage(error);
  if (limited) return limited;
  if (error.status === 404 && error.code === 'PHARMACY_NOT_FOUND') return copy.notFound;
  let text: string | null = null;
  if (error.code === 'PHARMACY_INVALID') {
    text =
      (error.reason ? copy.reasons[error.reason] : undefined) ??
      (error.reason ? staffCopy.pharmacy.stock.errors.reasons[error.reason] : undefined) ??
      copy.fallback;
  } else if (error.code === 'PHARMACY_CONFLICT') {
    text =
      (error.reason ? copy.conflicts[error.reason] : undefined) ??
      (error.reason ? staffCopy.pharmacy.stock.errors.conflicts[error.reason] : undefined) ??
      copy.fallback;
  } else if (error.status === 400) {
    text = copy.fallback;
  }
  if (text === null) return errorMessageFor(error.code);
  const sent = poItemOf(error.field);
  const item = sent === null ? null : rows ? (rows[sent - 1] ?? sent - 1) + 1 : sent;
  return item === null
    ? text
    : staffCopy.pharmacy.stock.errors.itemPrefix
        .replace('{n}', String(item))
        .replace('{text}', text);
}
