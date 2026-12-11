import { staffCopy } from '@/config/staff-copy';
import type { StockBreakdown } from './stock-types';
import { moneyConfig } from '@/config/money';

const copy = staffCopy.pharmacy.stock;
const meds = staffCopy.pharmacy.medicines;

/** What the screen needs to name a medicine's levels (all of it comes from the API row). */
export type StockStructure = {
  unit: string | null;
  packUnit: string | null;
  packsPerBox: number | null;
  unitsPerPack: number;
};

const plural = (word: string, n: number): string =>
  n === 1 || copy.unitsNoPlural.includes(word.toLowerCase()) ? word : `${word}s`;

/** "Tablet" (single unit) from the unit code; a calm default when the medicine has none. */
export function unitWord(unit: string | null): string {
  return (unit ? meds.units[unit] : undefined)?.toLowerCase() ?? copy.unitDefault;
}

/** "strip" (pack) from the pack code; a calm default when the medicine has none. */
export function packWord(packUnit: string | null): string {
  return (packUnit ? meds.packUnits[packUnit] : undefined)?.toLowerCase() ?? copy.packDefault;
}

/** 5 boxes, 0 packs, 7 units -> "5 boxes · 7 tablets". Zero stock reads "0 tablets". */
export function breakdownText(b: StockBreakdown, s: StockStructure): string {
  const parts: string[] = [];
  // below 0 the parts read as the amount short, with a minus sign in front
  const sign = b.negative ? '\u2212' : '';
  if (b.boxes > 0) parts.push(`${b.boxes} ${b.boxes === 1 ? copy.box : copy.boxes}`);
  if (b.packs > 0) parts.push(`${b.packs} ${plural(packWord(s.packUnit), b.packs)}`);
  if (b.units > 0 || parts.length === 0) {
    parts.push(`${b.units} ${plural(unitWord(s.unit), b.units)}`);
  }
  return `${sign}${parts.join(' · ')}`;
}

/** "1,234 tablets in all" for the hover/second line. */
export function totalUnitsText(n: number, s: StockStructure): string {
  return copy.totalUnits
    .replace('{n}', new Intl.NumberFormat(moneyConfig.locale).format(n))
    .replace('{unit}', plural(unitWord(s.unit), n));
}

/** "2027-12-31" -> "31/12/2027" (string work only: no time zone can move the day). */
export function dateText(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

/** The names of the entry levels this medicine offers, in the order a person thinks of them. */
export function entryUnitsFor(s: StockStructure): ('BOX' | 'PACK' | 'UNIT')[] {
  return s.packsPerBox !== null && s.packsPerBox > 0 ? ['BOX', 'PACK', 'UNIT'] : ['PACK', 'UNIT'];
}

/** The word for an entry level of this medicine ("box", "strip", "tablet"). */
export function entryUnitWord(level: 'BOX' | 'PACK' | 'UNIT', s: StockStructure): string {
  if (level === 'BOX') return copy.box;
  if (level === 'PACK') return packWord(s.packUnit);
  return unitWord(s.unit);
}
