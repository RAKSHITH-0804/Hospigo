import { staffCopy } from '@/config/staff-copy';
import { formatClock } from '@/lib/format-datetime';

const units = staffCopy.pharmacy.billing.units;

export type UnitLevel = 'LOOSE' | 'STRIP' | 'BOX';

/** "1 strip", "3 tablets", "2 boxes" */
export function unitText(level: UnitLevel, quantity: number): string {
  const one = units[level];
  const many =
    level === 'LOOSE' ? units.looseMany : level === 'STRIP' ? units.stripMany : units.boxMany;
  return `${quantity} ${quantity === 1 ? one : many}`;
}

/** Single units in one unit of a level (null when a box is asked and the medicine has no box size). */
export function unitsOfLevel(
  level: UnitLevel,
  unitsPerPack: number,
  packsPerBox: number | null,
): number | null {
  if (level === 'LOOSE') return 1;
  if (level === 'STRIP') return unitsPerPack;
  return packsPerBox && packsPerBox > 0 ? unitsPerPack * packsPerBox : null;
}

/** 1200 -> "12%", 250 -> "2.5%" (GST rates are kept in basis points) */
export function gstText(basisPoints: number): string {
  const percent = basisPoints / 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(2).replace(/0+$/, '')}%`;
}

/** "5" -> 500, "12.5" -> 1250, "0" -> 0; blank or not a rate (more than 100, three decimals, letters) -> null. */
export function bpOfPercentText(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const bp = Math.round(Number(t) * 100);
  return bp <= 10_000 ? bp : null;
}

/** Clock time of an ISO instant in the hospital time zone (the shared helper, never the viewer's own zone). */
export function timeText(iso: string): string {
  return formatClock(new Date(iso));
}

/** Rupees typed as "123.45" or "123" into paise; null when it is not a valid amount with at most two decimals. */
export function paiseOfInput(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  const [rupees, paise = ''] = t.split('.');
  return Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
}

/** Paise as the plain number a person types into a money box: 12345 -> "123.45", 12300 -> "123" */
export function inputOfPaise(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return rest === 0 ? String(rupees) : `${rupees}.${String(rest).padStart(2, '0')}`;
}
