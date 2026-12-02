import { opdWebConfig } from '@/config/opd';
import { dayInZone } from '@/lib/format-datetime';
/**
 * Calendar maths on plain days ("YYYY-MM-DD"), done in UTC so a day never shifts with the time
 * zone. No time of day anywhere: a follow-up date is a calendar day.
 */
export const DAY_MS = 24 * 60 * 60 * 1000;
export const GRID_CELLS = 42;

export type CalendarCell = { iso: string; day: number; inMonth: boolean };

export function toIsoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Parse a typed day as dd-mm-yyyy or dd/mm/yyyy into YYYY-MM-DD, or null if invalid.
 * Does not accept a future day when `maxIso` is set (usually today).
 */
export function parseTypedDay(raw: string, maxIso?: string, minIso?: string): string | null {
  const trimmed = raw.trim();
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1000) {
    return null;
  }
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const date = parseIsoDay(iso);
  if (!date || date.getUTCDate() !== day || date.getUTCMonth() + 1 !== month) {
    return null;
  }
  if (!isWithin(iso, minIso, maxIso)) {
    return null;
  }
  return iso;
}

/** Show an ISO day as dd-mm-yyyy for typed editing. */
export function formatTypedDay(iso: string): string {
  const date = parseIsoDay(iso);
  if (!date) {
    return '';
  }
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${d}-${m}-${date.getUTCFullYear()}`;
}

/** A real calendar day as UTC midnight, or null (so "2027-02-30" is refused, not rolled over). */
export function parseIsoDay(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return null;
  }
  const date = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && toIsoDay(date) === iso ? date : null;
}

export function addDays(iso: string, days: number): string {
  const date = parseIsoDay(iso);
  if (!date) {
    throw new Error(`Not a calendar day: ${iso}`);
  }
  return toIsoDay(new Date(date.getTime() + days * DAY_MS));
}

/** Today's business day (YYYY-MM-DD) in the hospital time zone (not the viewer's own zone). */
export function hospitalTodayIso(
  now: Date = new Date(),
  timeZone: string = opdWebConfig.reportTimeZone,
): string {
  return dayInZone(now, timeZone);
}

/** The six weeks (42 days) shown for one month; days of the neighbour months are marked. */
export function monthGrid(year: number, month0: number, weekStart: number): CalendarCell[] {
  const first = new Date(Date.UTC(year, month0, 1));
  const offset = (first.getUTCDay() - weekStart + 7) % 7;
  const start = first.getTime() - offset * DAY_MS;
  return Array.from({ length: GRID_CELLS }, (_, i) => {
    const date = new Date(start + i * DAY_MS);
    return {
      iso: toIsoDay(date),
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() === month0,
    };
  });
}

export function shiftMonth(
  year: number,
  month0: number,
  delta: number,
): { year: number; month0: number } {
  const index = year * 12 + month0 + delta;
  return { year: Math.floor(index / 12), month0: ((index % 12) + 12) % 12 };
}

/** Weekday numbers (0 = Sunday) in the order the week is shown. */
export function weekdayOrder(weekStart: number): number[] {
  return Array.from({ length: 7 }, (_, i) => (weekStart + i) % 7);
}

/** ISO days compare correctly as plain text. */
export function isWithin(iso: string, min?: string, max?: string): boolean {
  return (min === undefined || iso >= min) && (max === undefined || iso <= max);
}

export { dayInZone };
