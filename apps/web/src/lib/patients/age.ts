/**
 * The date of birth typed on the register form, and the age worked out from it.
 * Dates are plain `yyyy-mm-dd` texts (no time zones): "today" is passed in (the hospital's day).
 */

export type AgeParts = { years: number; months: number; days: number };

/** Digits only, at most 8, shown as dd-mm-yyyy while typing (a pasted dd/mm/yyyy gives the same text). */
export function formatDobInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  let out = digits.slice(0, 2);
  if (digits.length > 2) {
    out += `-${digits.slice(2, 4)}`;
  }
  if (digits.length > 4) {
    out += `-${digits.slice(4)}`;
  }
  return out;
}

export type DobParse =
  | { status: 'empty' }
  | { status: 'incomplete' }
  | { status: 'invalid' }
  | { status: 'future' }
  | { status: 'ok'; iso: string };

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

/** The date of birth text (dd-mm-yyyy or dd/mm/yyyy) against today's date (`yyyy-mm-dd`). */
export function parseDobText(text: string, todayIso: string, maxAgeYears = 150): DobParse {
  const trimmed = text.trim();
  if (!trimmed) {
    return { status: 'empty' };
  }
  const match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(trimmed);
  if (!match) {
    return { status: 'incomplete' };
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const real = new Date(Date.UTC(year, month - 1, day));
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    real.getUTCFullYear() !== year ||
    real.getUTCMonth() !== month - 1 ||
    real.getUTCDate() !== day
  ) {
    return { status: 'invalid' };
  }
  const iso = `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
  if (iso > todayIso) {
    return { status: 'future' };
  }
  if (year < Number(todayIso.slice(0, 4)) - maxAgeYears) {
    return { status: 'invalid' };
  }
  return { status: 'ok', iso };
}

function daysBetween(fromY: number, fromM: number, fromD: number, to: string): number {
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fromY, fromM - 1, fromD)) / 86_400_000);
}

/**
 * Years, months and days from the date of birth to today. Whole months first (a month is complete on the same
 * day number; a day the month does not have, such as 29 February or 31 January, falls on the month's last day),
 * then the days left over. A date of birth after today gives null.
 */
export function ageFromDob(dobIso: string, todayIso: string): AgeParts | null {
  if (dobIso > todayIso) {
    return null;
  }
  const [by, bm, bd] = dobIso.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = todayIso.split('-').map(Number) as [number, number, number];
  let months = (ty - by) * 12 + (tm - bm);
  // this month's day-of-month is reached at the birth day, or at the month's last day when it has fewer days
  const reachedDay = Math.min(bd, new Date(Date.UTC(ty, tm, 0)).getUTCDate());
  if (td < reachedDay) {
    months -= 1;
  }
  // the day the last whole month ended on, clamped to the length of that month
  const anchorIndex = bm - 1 + months;
  const anchorYear = by + Math.floor(anchorIndex / 12);
  const anchorMonth = (((anchorIndex % 12) + 12) % 12) + 1;
  const monthLength = new Date(Date.UTC(anchorYear, anchorMonth, 0)).getUTCDate();
  const anchorDay = Math.min(bd, monthLength);
  return {
    years: Math.floor(months / 12),
    months: months % 12,
    days: daysBetween(anchorYear, anchorMonth, anchorDay, todayIso),
  };
}

/** "20 y 7 m 0 d" */
export function formatAgeParts(
  age: AgeParts,
  units: { year: string; month: string; day: string },
): string {
  return `${age.years} ${units.year} ${age.months} ${units.month} ${age.days} ${units.day}`;
}

/** `yyyy-mm-dd` as dd-mm-yyyy (empty for anything else). */
export function isoToDisplayDate(iso: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
}
