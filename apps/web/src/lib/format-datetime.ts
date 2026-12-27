import { opdWebConfig } from '@/config/opd';
import { patientsWebConfig } from '@/config/patients';
import { EMPTY_VALUE } from '@/lib/patients/format';

/**
 * ONE place that turns an instant into text for the staff UI. Always uses the configured locale
 * and the hospital time zone, so the server and the browser print the same string (no hydration
 * mismatch from the viewer's own zone).
 */

export function hospitalTimeZone(): string {
  return opdWebConfig.reportTimeZone;
}

/**
 * The calendar day (YYYY-MM-DD) of an instant in a time zone. The ONE place the web turns "now" into
 * a day: never use the browser's own zone for a business day (a hospital's day is the hospital's).
 */
export function dayInZone(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const pick = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}

/** "Sun, 27 Dec, 2026": a day with its weekday, in the hospital time zone (the date chip). */
export function weekdayDate(
  date: Date,
  locale: string = patientsWebConfig.dateLocale,
  timeZone: string = opdWebConfig.reportTimeZone,
): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone,
  }).format(date);
}

/** The hour (0 to 23) of a moment in the hospital time zone (for the greeting). */
export function hospitalHour(date: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: hospitalTimeZone(),
    }).format(date),
  );
}

export function dateLocale(): string {
  return patientsWebConfig.dateLocale;
}

/** Clock time (hours and minutes) in the hospital time zone. */
export function formatClock(
  date: Date,
  locale: string = dateLocale(),
  timeZone: string = hospitalTimeZone(),
): string {
  if (Number.isNaN(date.getTime())) {
    return EMPTY_VALUE;
  }
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(date);
}

/** Date and time of an ISO timestamp in the hospital time zone. */
export function formatDateTime(
  iso: string | null | undefined,
  locale: string = dateLocale(),
  timeZone: string = hospitalTimeZone(),
): string {
  if (!iso) {
    return EMPTY_VALUE;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return EMPTY_VALUE;
  }
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(date);
}

/**
 * A longer date-and-time for admin lists (for example last sign-in). Same zone and locale as
 * formatDateTime, with seconds so two close events stay distinct.
 */
export function formatDateTimeLong(
  iso: string | null | undefined,
  locale: string = dateLocale(),
  timeZone: string = hospitalTimeZone(),
): string {
  if (!iso) {
    return EMPTY_VALUE;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return EMPTY_VALUE;
  }
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone,
  }).format(date);
}

const PLAIN_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A date in the Indian order DD/MM/YYYY, from the one place every Pharmacy billing screen uses (expiry, bill dates,
 * report days). A plain date ("2031-12-31") is rewritten as it stands (no time zone can move it); a timestamp is
 * shown as the day it is in the hospital time zone.
 */
export function formatDate(value: string | null | undefined): string {
  if (!value) {
    return EMPTY_VALUE;
  }
  const plain = PLAIN_DATE.exec(value);
  if (plain) {
    return `${plain[3]}/${plain[2]}/${plain[1]}`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return EMPTY_VALUE;
  }
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: hospitalTimeZone(),
  }).format(date);
}

/** DD/MM/YYYY and the clock time, for a timestamp (a bill, a shift, a receipt). */
export function formatDateAndTime(iso: string | null | undefined): string {
  if (!iso) {
    return EMPTY_VALUE;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return EMPTY_VALUE;
  }
  return `${formatDate(iso)} ${formatClock(date)}`;
}

/** "GMT+5:30" -> minutes east of UTC (330). */
function offsetMinutes(at: Date, timeZone: string): number {
  const name =
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const match = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === '-' ? -minutes : minutes;
}

/** The hospital clock now, as a date-and-time box holds it: "2026-12-24T14:05". */
export function hospitalNowLocal(
  now: Date = new Date(),
  timeZone: string = hospitalTimeZone(),
): string {
  const wall = now.getTime() + offsetMinutes(now, timeZone) * 60_000;
  return new Date(wall).toISOString().slice(0, 16);
}

/**
 * The first or the last moment of a hospital day ("2026-12-08") as an ISO instant, for the API (an offer is valid from
 * the start of its first day to the end of its last day, in the hospital's own zone, never the browser's).
 */
export function hospitalDayBoundary(
  day: string,
  edge: 'start' | 'end',
  timeZone: string = hospitalTimeZone(),
): string {
  const plain = PLAIN_DATE.exec(day);
  if (!plain) {
    return '';
  }
  const [y, m, d] = [Number(plain[1]), Number(plain[2]), Number(plain[3])];
  const wall =
    edge === 'start' ? Date.UTC(y, m - 1, d, 0, 0, 0, 0) : Date.UTC(y, m - 1, d, 23, 59, 59, 999);
  const guess = new Date(wall);
  return new Date(wall - offsetMinutes(guess, timeZone) * 60_000).toISOString();
}

/**
 * The value of a date-and-time box ("2026-12-08T14:30") read as the hospital's own clock, as an ISO
 * instant for the API; "" when the box is empty or not a date.
 */
export function hospitalLocalToIso(value: string, timeZone: string = hospitalTimeZone()): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) {
    return '';
  }
  const [y, m, d, h, min] = match.slice(1).map(Number) as [number, number, number, number, number];
  const wall = Date.UTC(y, m - 1, d, h, min);
  return new Date(wall - offsetMinutes(new Date(wall), timeZone) * 60_000).toISOString();
}

const UTC_NOON = (day: string) => new Date(`${day}T12:00:00.000Z`);

/** "9 Dec" for a plain date (YYYY-MM-DD). */
export function dayMonth(day: string): string {
  const date = UTC_NOON(day);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
}

/** "9 Dec 2026" for a plain date (YYYY-MM-DD). */
export function dayMonthYear(day: string): string {
  const date = UTC_NOON(day);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
