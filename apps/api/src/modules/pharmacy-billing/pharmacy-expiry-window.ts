/**
 * The expiry stop window: a batch whose last day is on or before (today + N months) is "inside the window" and cannot
 * be sold. Months are added on the calendar (31 Aug + 1 month = 30 Sep, never a date that does not exist).
 */
export function addMonthsIso(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(d, last);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The last expiry day that is already blocked for a medicine (today with 0 months: only expired batches). */
export function stopCutoff(today: string, months: number): string {
  return months === 0 ? today : addMonthsIso(today, months);
}

/** True when a batch expiring on `expiryDate` may still be sold today. Compare ISO dates as text. */
export function isSellableBatch(expiryDate: string, today: string, months: number): boolean {
  return months === 0 ? expiryDate >= today : expiryDate > stopCutoff(today, months);
}

/** The first expiry date that can still be sold today (the stock engine refuses an earlier one). */
export function minSellableExpiry(today: string, months: number): string {
  if (months === 0) return today;
  const next = new Date(`${stopCutoff(today, months)}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}
