import { formatTypedDay, parseTypedDay, shiftMonth } from '@/lib/dates/calendar';

/**
 * What a date box holds: "YYYY-MM-DD", or "YYYY-MM-DDThh:mm" (24 hour, the hospital's own clock)
 * when it asks for a time too. What a person sees and types is "dd-mm-yyyy" and "dd-mm-yyyy hh:mm".
 */
export type Clock = { hour: number; minute: number };

// "14:30", "2:30 pm", "02.30PM": without AM or PM the hour is read on the 24 hour clock
const CLOCK = /^(\d{1,2})[:.](\d{2})(?:\s*([ap])\.?(?:\s*m\.?)?)?$/i;

export const two = (n: number): string => String(n).padStart(2, '0');

export function parseTypedClock(raw: string): Clock | null {
  const match = CLOCK.exec(raw.trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (minute > 59) return null;
  if (match[3]) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (match[3].toLowerCase() === 'p' ? 12 : 0);
  } else if (hour > 23) {
    return null;
  }
  return { hour, minute };
}

export function joinValue(day: string, clock: Clock): string {
  return `${day}T${two(clock.hour)}:${two(clock.minute)}`;
}

export function splitValue(value: string): { day: string; clock: Clock | null } {
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  if (!match) return { day: '', clock: null };
  return {
    day: match[1]!,
    clock: match[2] ? { hour: Number(match[2]), minute: Number(match[3]) } : null,
  };
}

/** The value of a typed text: "" when the box is empty, null when it is not a whole date (and time). */
export function parseTyped(raw: string, withTime: boolean): string | null {
  const text = raw.trim();
  if (!text) return '';
  if (!withTime) return parseTypedDay(text);
  const parts = /^(\S+)\s+(.+)$/.exec(text);
  const day = parts ? parseTypedDay(parts[1]!) : null;
  const clock = parts ? parseTypedClock(parts[2]!) : null;
  return day && clock ? joinValue(day, clock) : null;
}

export function formatTyped(
  value: string,
  withTime: boolean,
  names: { am: string; pm: string },
): string {
  const { day, clock } = splitValue(value);
  if (!day) return '';
  if (!withTime || !clock) return formatTypedDay(day);
  const hour = ((clock.hour + 11) % 12) + 1;
  const period = clock.hour < 12 ? names.am : names.pm;
  return `${formatTypedDay(day)} ${two(hour)}:${two(clock.minute)} ${period}`;
}

/** The same day of another month, held back to that month's last day (31 March and one back). */
export function addMonths(iso: string, delta: number): string {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  const to = shiftMonth(year, month - 1, delta);
  const last = new Date(Date.UTC(to.year, to.month0 + 1, 0)).getUTCDate();
  return `${to.year}-${two(to.month0 + 1)}-${two(Math.min(day, last))}`;
}

/** The day held inside the first and last day allowed. */
export function clampDay(iso: string, min?: string, max?: string): string {
  if (min !== undefined && iso < min) return min;
  if (max !== undefined && iso > max) return max;
  return iso;
}
