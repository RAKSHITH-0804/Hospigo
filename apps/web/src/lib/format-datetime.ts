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
