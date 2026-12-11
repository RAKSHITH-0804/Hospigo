import type { RoundingMode } from './pharmacy-billing.config';

/**
 * The money arithmetic of a pharmacy bill, in integer paise only. One place, so the quote, the sale and the tests can
 * never disagree. Prices on a medicine are MRP per pack and INCLUDE GST; the bill shows the rate without GST, the GST
 * percent and the amount with GST.
 */
export type UnitLevel = 'LOOSE' | 'STRIP' | 'BOX';

/** a / b rounded half up, for non-negative whole numbers (BigInt inside, so a big bill never loses a paisa) */
export function divRound(a: number, b: number): number {
  const num = BigInt(a) * 2n + BigInt(b);
  return Number(num / (BigInt(b) * 2n));
}

/** Single units in one unit of a level; null when the medicine has no such level (a box needs packs per box). */
export function unitsOfLevel(
  level: UnitLevel,
  unitsPerPack: number,
  packsPerBox: number | null,
): number | null {
  if (level === 'LOOSE') return 1;
  if (level === 'STRIP') return unitsPerPack;
  return packsPerBox && packsPerBox > 0 ? unitsPerPack * packsPerBox : null;
}

/** The amount (with GST) of `quantityUnits` single units at the pack MRP. Loose price = pack MRP / units per pack. */
export function listAmount(
  mrpPerPackPaise: number,
  unitsPerPack: number,
  quantityUnits: number,
): number {
  return Number(
    (BigInt(mrpPerPackPaise) * BigInt(quantityUnits) * 2n + BigInt(unitsPerPack)) /
      (BigInt(unitsPerPack) * 2n),
  );
}

/** The price of ONE unit of the entered level at the MRP (what is shown to the pharmacist as the price). */
export function listUnitPrice(
  mrpPerPackPaise: number,
  unitsPerPack: number,
  levelUnits: number,
): number {
  return listAmount(mrpPerPackPaise, unitsPerPack, levelUnits);
}

/**
 * GST of one line. `gross` is the amount with GST before any discount. Setting gstOnDiscountedPrice (default):
 * GST is worked out on what is paid after the discount. Off: GST stays what it was on the full price and the discount
 * comes out of the taxable value. The result always satisfies taxable + gst = gross - discount.
 */
export function splitGst(
  gross: number,
  discount: number,
  gstRateBp: number,
  gstOnDiscountedPrice: boolean,
): { taxable: number; gst: number; total: number } {
  const total = gross - discount;
  if (gstOnDiscountedPrice) {
    const taxable = divRound(total * 10_000, 10_000 + gstRateBp);
    return { taxable, gst: total - taxable, total };
  }
  const gst = gross - divRound(gross * 10_000, 10_000 + gstRateBp);
  return { taxable: total - gst, gst, total };
}

/** Round the bill total once (never a line). NEAREST: 50 paise and up go to the next rupee. DOWN: drop the paise. */
export function roundBill(total: number, mode: RoundingMode): { total: number; roundOff: number } {
  if (mode === 'NONE') return { total, roundOff: 0 };
  const rupees = Math.floor(total / 100);
  const paise = total % 100;
  const rounded = mode === 'DOWN' ? rupees * 100 : (paise >= 50 ? rupees + 1 : rupees) * 100;
  return { total: rounded, roundOff: rounded - total };
}

/**
 * Share `total` paise over lines in proportion to their `caps` (the most each line can take), never giving a line more
 * than its cap, and giving every paisa out (the leftover paise go one each to the lines with the most room).
 * `total` must not exceed the sum of the caps.
 */
export function spreadAmount(total: number, caps: number[]): number[] {
  const sum = caps.reduce((n, c) => n + c, 0);
  if (total > sum || total < 0) throw new Error('spreadAmount: total outside the capacity');
  if (sum === 0) return caps.map(() => 0);
  const shares = caps.map((c) => Number((BigInt(total) * BigInt(c)) / BigInt(sum)));
  let left = total - shares.reduce((n, s) => n + s, 0);
  const order = caps
    .map((_, i) => i)
    .sort((a, b) => caps[b]! - shares[b]! - (caps[a]! - shares[a]!) || a - b);
  for (const i of order) {
    if (left === 0) break;
    if (shares[i]! < caps[i]!) {
      shares[i]! += 1;
      left -= 1;
    }
  }
  return shares;
}
