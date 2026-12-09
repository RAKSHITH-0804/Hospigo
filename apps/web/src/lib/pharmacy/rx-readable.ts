import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.pharmacy.rx.readable;
const fill = (text: string, n: number | string, unit = '') =>
  text.replace('{n}', String(n)).replace('{unit}', unit);

type Line = { dose: string; frequency: string; duration: string; totalDose?: string | null };

/** "tablets" from the whole-course text "15 tablets" (the unit of the medicine itself); null when there is none. */
function unitOf(line: Line): string | null {
  const m = /^\d+(?:\.\d)?\s+([a-z]+)$/i.exec(line.totalDose ?? '');
  return m ? m[1]!.toLowerCase().replace(/s$/, '') : null;
}

/** A bare number for the dose is units ("1" -> "1 tablet"); words are left as the doctor wrote them. */
export function readableDose(line: Line): string {
  const n = /^\s*(\d{1,3})\s*$/.exec(line.dose);
  if (!n) return line.dose;
  const unit = unitOf(line);
  return unit
    ? `${n[1]} ${Number(n[1]) === 1 ? unit : `${unit}s`}`
    : fill(Number(n[1]) === 1 ? copy.unitOne : copy.unitMany, n[1]!);
}

/** A bare number for the frequency is times a day ("3" -> "3 times a day"). */
export function readableFrequency(line: Line): string {
  const n = /^\s*(\d)\s*$/.exec(line.frequency);
  if (!n) return line.frequency;
  return fill(Number(n[1]) === 1 ? copy.timeOne : copy.timeMany, n[1]!);
}

/** A bare number for the duration is days ("15" -> "15 days"). */
export function readableDuration(line: Line): string {
  const n = /^\s*(\d{1,3})\s*$/.exec(line.duration);
  if (!n) return line.duration;
  return fill(Number(n[1]) === 1 ? copy.dayOne : copy.dayMany, n[1]!);
}

/** "1 tablet, 1 time a day, 15 days" (what the basket line says the doctor wrote). */
export function readableRx(line: Line): string {
  return [readableDose(line), readableFrequency(line), readableDuration(line)].join(', ');
}
