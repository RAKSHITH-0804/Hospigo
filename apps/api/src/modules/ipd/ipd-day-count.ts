/**
 * Which days of a stay are charged, in which room, and at what amount. Pure functions: no database, no
 * clock. Money is integer paise; a day is a calendar date (YYYY-MM-DD) in the hospital's time zone.
 *
 * - While the patient is in hospital only FINISHED days count: today is never charged in advance.
 * - At discharge: an insured patient pays the discharge day too (both ends counted); a self-pay patient
 *   does not, but a self-pay patient admitted and discharged the same day pays one day.
 * - Room of a day: the last bed that covers any part of it, so a move charges the new room that same day.
 *   A day without a bed (waiting) has no room rent.
 * - Rate of a day: the one in force that day; a day before the first rate takes the first rate.
 */
import { localDate, startOfLocalDay } from '../opd-prices/local-date';

export type StayBed = { id: string; categoryId: string; from: Date; to: Date | null };

export type Stay = {
  /** As first recorded: tells whether the bed was given at admission. */
  recordedAdmittedAt: Date;
  /** The corrected time when there is one. */
  admittedAt: Date;
  /** Null while the patient is in hospital. */
  dischargedAt: Date | null;
  insured: boolean;
  /** Oldest first. */
  beds: StayBed[];
};

/** A dated amount. Among rows of one date the later one in the list wins. */
export type DatedAmount = { effectiveFrom: string; paise: number };

export type StayRates = {
  /** By room category id, each oldest first. */
  room: Map<string, DatedAmount[]>;
  nursing: DatedAmount[];
  dutyDoctor: DatedAmount[];
};

export type DailyKind = 'ROOM_RENT' | 'NURSING' | 'DUTY_DOCTOR';

export type DueLine = {
  date: string;
  kind: DailyKind;
  paise: number;
  bedAssignmentId: string | null;
  categoryId: string | null;
};

/**
 * The start of a local day, remembered: a bed board works through every day of every stay, and working out the
 * same midnight again and again is what takes the time. The answer for a date and zone never changes.
 */
const starts = new Map<string, number>();
const STARTS_KEPT = 5_000;
function dayStart(day: string, zone: string): Date {
  const key = `${zone}|${day}`;
  let at = starts.get(key);
  if (at === undefined) {
    at = startOfLocalDay(day, zone).getTime();
    if (starts.size >= STARTS_KEPT) starts.clear();
    starts.set(key, at);
  }
  return new Date(at);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The charged days, oldest first. */
export function countedDays(stay: Stay, now: Date, zone: string): string[] {
  const first = localDate(stay.admittedAt, zone);
  let last: string;
  if (stay.dischargedAt) {
    const end = localDate(stay.dischargedAt, zone);
    last = stay.insured ? end : addDays(end, -1);
    if (last < first) last = first;
  } else {
    last = addDays(localDate(now, zone), -1);
  }
  const days: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The bed whose room is charged for that day, or null (no bed: no room rent). */
export function bedOfDay(stay: Stay, day: string, zone: string): StayBed | null {
  const start = dayStart(day, zone);
  const next = dayStart(addDays(day, 1), zone);
  let found: StayBed | null = null;
  for (const bed of stay.beds) {
    const covers = bed.from < next && (bed.to === null || bed.to > start);
    if (covers && (found === null || bed.from >= found.from)) found = bed;
  }
  if (found) return found;
  // discharged at exactly 00:00: the bed held at discharge
  const end = stay.dischargedAt;
  if (end && localDate(end, zone) === day) {
    const held = stay.beds.find((b) => b.to?.getTime() === end.getTime());
    if (held) return held;
  }
  // admitted straight into a bed, then the admission time was corrected to earlier
  const first = stay.beds[0];
  if (
    first &&
    first.from.getTime() === stay.recordedAdmittedAt.getTime() &&
    day < localDate(first.from, zone)
  ) {
    return first;
  }
  return null;
}

/** The amount in force on that day; before the first one, the first one; none at all, zero. */
export function amountOn(amounts: readonly DatedAmount[], day: string): number {
  let inForce: DatedAmount | null = null;
  let earliest: DatedAmount | null = null;
  for (const a of amounts) {
    if (a.effectiveFrom <= day && (!inForce || a.effectiveFrom >= inForce.effectiveFrom)) {
      inForce = a;
    }
    if (!earliest || a.effectiveFrom <= earliest.effectiveFrom) earliest = a;
  }
  return (inForce ?? earliest)?.paise ?? 0;
}

/** Every daily charge the stay should carry now. A zero amount gives no line. */
export function dueLines(stay: Stay, rates: StayRates, now: Date, zone: string): DueLine[] {
  const lines: DueLine[] = [];
  for (const date of countedDays(stay, now, zone)) {
    const bed = bedOfDay(stay, date, zone);
    if (bed) {
      const paise = amountOn(rates.room.get(bed.categoryId) ?? [], date);
      if (paise > 0) {
        lines.push({
          date,
          kind: 'ROOM_RENT',
          paise,
          bedAssignmentId: bed.id,
          categoryId: bed.categoryId,
        });
      }
    }
    for (const [kind, amounts] of [
      ['NURSING', rates.nursing],
      ['DUTY_DOCTOR', rates.dutyDoctor],
    ] as const) {
      const paise = amountOn(amounts, date);
      if (paise > 0) {
        lines.push({ date, kind, paise, bedAssignmentId: null, categoryId: null });
      }
    }
  }
  return lines;
}
