import { isRealDate } from '../../opd-prices/local-date';
import { StockEngineError } from './stock-errors';

/**
 * THE expiry convention, in one place. A pack marked 12/2027 is stored as the last day of that month
 * (2027-12-31). A pack is sellable THROUGH its expiry date and is expired from the next day, in the HOSPITAL day
 * (the caller passes the hospital today). The SQL function pharmacy_is_expired mirrors this; a parity test keeps
 * the two equal, including the days around midnight.
 */

const pad = (n: number): string => String(n).padStart(2, '0');

export function lastDayOfMonth(year: number, month: number): string {
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(day)}`;
}

function monthEnd(year: number, month: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || month < 1 || month > 12) {
    throw new StockEngineError('EXPIRY_INVALID', 'expiry');
  }
  return lastDayOfMonth(year, month);
}

/**
 * What a person types: `MM/YYYY` or `YYYY-MM` (stored as the last day of the month) or an exact date
 * `YYYY-MM-DD`. Returns the date to store, or throws EXPIRY_INVALID.
 */
export function parseExpiryInput(input: string): string {
  const text = typeof input === 'string' ? input.trim() : '';
  let m = /^(\d{1,2})\/(\d{4})$/.exec(text);
  if (m) return monthEnd(Number(m[2]), Number(m[1]));
  m = /^(\d{4})-(\d{2})$/.exec(text);
  if (m) return monthEnd(Number(m[1]), Number(m[2]));
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (m && isRealDate(text) && Number(m[1]) >= 2000 && Number(m[1]) <= 2100) return text;
  throw new StockEngineError('EXPIRY_INVALID', 'expiry');
}

/** Expired from the day AFTER the expiry date (ISO dates compare as text). */
export function isExpired(expiryDate: string, today: string): boolean {
  return expiryDate < today;
}

/** Whole days from today to the expiry date (0 on the expiry day itself, negative once expired). */
export function daysToExpiry(expiryDate: string, today: string): number {
  const a = Date.parse(`${expiryDate}T00:00:00Z`);
  const b = Date.parse(`${today}T00:00:00Z`);
  return Math.round((a - b) / 86_400_000);
}

/** Not expired, and within the hospital expiring-soon days. */
export function isNearExpiry(expiryDate: string, today: string, soonDays: number): boolean {
  return !isExpired(expiryDate, today) && daysToExpiry(expiryDate, today) <= soonDays;
}

/** The latest expiry a receipt may carry: far enough for any real pack, near enough to catch a typo. */
export const MAX_EXPIRY_YEARS_AHEAD = 15;
