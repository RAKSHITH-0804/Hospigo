/**
 * How a quantity in single units reads on the shelf: boxes, packs and loose units.
 * 757 tablets, 15 per strip and 10 strips per box = 5 boxes, 0 strips and 7 tablets.
 * Without a box level there are no boxes (boxes is 0 and the packs carry everything).
 * The API sends this breakdown with the numbers, so the web never repeats the arithmetic.
 */
export type StockBreakdown = {
  boxes: number;
  packs: number;
  units: number;
  /** True when the quantity is below 0 (a sale went out before its goods were entered): the parts then read as the amount short. */
  negative?: true;
};

/** Like breakdownUnits, but a quantity below 0 reads as the amount short, marked `negative`. */
export function signedBreakdown(
  totalUnits: number,
  unitsPerPack: number,
  packsPerBox: number | null,
): StockBreakdown {
  return totalUnits < 0
    ? { ...breakdownUnits(-totalUnits, unitsPerPack, packsPerBox), negative: true }
    : breakdownUnits(totalUnits, unitsPerPack, packsPerBox);
}

export function breakdownUnits(
  totalUnits: number,
  unitsPerPack: number,
  packsPerBox: number | null,
): StockBreakdown {
  if (!Number.isInteger(totalUnits) || totalUnits < 0) {
    throw new RangeError('quantity must be a whole number, 0 or more');
  }
  if (!Number.isInteger(unitsPerPack) || unitsPerPack < 1) {
    throw new RangeError('units per pack must be at least 1');
  }
  if (packsPerBox !== null && (!Number.isInteger(packsPerBox) || packsPerBox < 1)) {
    throw new RangeError('packs per box must be at least 1');
  }
  const unitsPerBox = packsPerBox ? packsPerBox * unitsPerPack : null;
  const boxes = unitsPerBox ? Math.floor(totalUnits / unitsPerBox) : 0;
  const afterBoxes = unitsPerBox ? totalUnits - boxes * unitsPerBox : totalUnits;
  const packs = Math.floor(afterBoxes / unitsPerPack);
  return { boxes, packs, units: afterBoxes - packs * unitsPerPack };
}
