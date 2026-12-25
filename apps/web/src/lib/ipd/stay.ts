import { dayInZone, hospitalTimeZone } from '@/lib/format-datetime';

const DAY_MS = 86_400_000;

/** "Day 3": the admission date is day 1, on the hospital's calendar. */
export function stayDay(admittedAt: string, now: Date = new Date()): number {
  const zone = hospitalTimeZone();
  const from = Date.parse(`${dayInZone(new Date(admittedAt), zone)}T00:00:00Z`);
  const to = Date.parse(`${dayInZone(now, zone)}T00:00:00Z`);
  return Math.max(1, Math.round((to - from) / DAY_MS) + 1);
}

/**
 * The start of a bed stay as the screens show it. The stored rows keep the recorded times; where the patient
 * went straight into a bed (the first stay starts exactly at the recorded admission time) and that time was
 * corrected, the stay is shown from the corrected one. A bed given later keeps its own time.
 */
export function shownBedStart(
  file: { admittedAt: string; recordedAdmittedAt: string | null },
  from: string,
  index: number,
): string {
  const recorded = file.recordedAdmittedAt;
  return index === 0 && recorded && Date.parse(from) === Date.parse(recorded)
    ? file.admittedAt
    : from;
}
