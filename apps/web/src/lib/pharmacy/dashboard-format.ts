import { staffCopy } from '@/config/staff-copy';
import { hospitalTimeZone } from '@/lib/format-datetime';

/** Money in short form for a chart bar: 1420000 paise -> "14.2k", 12500000 -> "1.25L" (rupees, Indian grouping). */
export function shortRupees(paise: number): string {
  const rupees = Math.max(0, Math.round(paise / 100));
  if (rupees >= 100_000) return `${trim(rupees / 100_000)}L`;
  if (rupees >= 1_000) return `${trim(rupees / 1_000)}k`;
  return String(rupees);
}

const trim = (value: number): string => String(Math.round(value * 10) / 10);

/** The short weekday of a plain date (YYYY-MM-DD) in the hospital's time zone: "Wed". */
export function weekdayShort(day: string): string {
  const date = new Date(`${day}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(date);
}

/** "Tuesday 8 December 2026" for a plain date. */
export function longDate(day: string): string {
  const date = new Date(`${day}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
    .format(date)
    .replace(',', '');
}

/** The hour (0 to 23) in the hospital's time zone, for the greeting. */
export function hospitalHour(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    hour12: false,
    timeZone: hospitalTimeZone(),
  }).formatToParts(now);
  return Number(parts.find((p) => p.type === 'hour')?.value ?? 12) % 24;
}

/** "tablets" for a unit code and a quantity; "units" when the medicine has no unit word. */
export function unitWord(unit: string | null, quantity: number): string {
  const word = unit ? staffCopy.pharmacy.medicines.units[unit] : undefined;
  if (!word) return staffCopy.pharmacy.dashboard.top.units;
  const lower = word.toLowerCase();
  return quantity === 1 ? lower : `${lower}s`;
}
