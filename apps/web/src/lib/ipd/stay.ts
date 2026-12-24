import { dayInZone, hospitalTimeZone } from '@/lib/format-datetime';

const DAY_MS = 86_400_000;

/** "Day 3": the admission date is day 1, on the hospital's calendar. */
export function stayDay(admittedAt: string, now: Date = new Date()): number {
  const zone = hospitalTimeZone();
  const from = Date.parse(`${dayInZone(new Date(admittedAt), zone)}T00:00:00Z`);
  const to = Date.parse(`${dayInZone(now, zone)}T00:00:00Z`);
  return Math.max(1, Math.round((to - from) / DAY_MS) + 1);
}
