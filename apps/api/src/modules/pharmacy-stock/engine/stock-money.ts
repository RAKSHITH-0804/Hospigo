import { StockEngineError } from './stock-errors';

/** Caps agreed for Pharmacy stock (decision 10). The database CHECKs carry the same numbers. */
export const STOCK_LIMITS = {
  maxUnitsPerLine: 1_000_000,
  maxTotalPaise: 2_147_483_647,
  maxLines: 200,
} as const;

export type EntryUnit = 'BOX' | 'PACK' | 'UNIT';
export type PackStructure = { unitsPerPack: number; packsPerBox: number | null };

/**
 * amount x numerator / denominator, rounded HALF UP once, in whole numbers. This is the ONE rounding rule for a
 * derived money value (a per-pack cost from a box price, a value of some units of a pack ...). It mirrors the SQL
 * function pharmacy_scale_paise; a parity test keeps the two equal. No unit price is ever stored rounded.
 */
export function scalePaise(amount: number, numerator: number, denominator: number): number {
  if (!Number.isInteger(amount) || !Number.isInteger(numerator) || !Number.isInteger(denominator)) {
    throw new RangeError('scalePaise needs whole numbers');
  }
  if (denominator <= 0 || amount < 0 || numerator < 0) {
    throw new RangeError('scalePaise needs a positive denominator and no negative amounts');
  }
  const a = BigInt(amount);
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  return Number((a * n * 2n + d) / (2n * d));
}

/** Units in one entered unit: BOX = packs per box x units per pack, PACK = units per pack, UNIT = 1. */
export function entryFactor(unit: EntryUnit, structure: PackStructure): number {
  if (unit === 'UNIT') return 1;
  if (unit === 'PACK') return structure.unitsPerPack;
  if (!structure.packsPerBox) {
    throw new StockEngineError('ENTRY_UNIT_NOT_AVAILABLE', 'enteredUnit');
  }
  return structure.packsPerBox * structure.unitsPerPack;
}

export type ReceiptLineInput = {
  enteredUnit: EntryUnit;
  /** paid quantity in the entered unit */
  enteredQuantity: number;
  /** free quantity in the same entered unit (adds stock, not cost) */
  freeQuantity: number;
  /** price per entered unit (per box, per pack or per unit, as on the invoice), in paise */
  enteredPricePaise: number;
  /** the printed price of one PACK, in paise */
  mrpPerPackPaise: number;
};

export type ComputedLine = {
  paidUnits: number;
  freeUnits: number;
  quantityUnits: number;
  /** entered quantity x entered price, exactly (no rounding) */
  lineTotalPaise: number;
  /** the line total spread over paid plus free units, per pack, rounded half up once */
  costPerPackPaise: number;
  mrpPerPackPaise: number;
  /** a warning for the form, never a refusal */
  mrpBelowCost: boolean;
};

const whole = (v: unknown, min: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min;

/** The arithmetic of one receipt line, in one place (the preview and the receipt both use it). */
export function computeReceiptLine(
  structure: PackStructure,
  input: ReceiptLineInput,
): ComputedLine {
  if (!whole(input.enteredQuantity, 0))
    throw new StockEngineError('QUANTITY_INVALID', 'enteredQuantity');
  if (!whole(input.freeQuantity, 0)) throw new StockEngineError('QUANTITY_INVALID', 'freeQuantity');
  if (input.enteredQuantity + input.freeQuantity <= 0) {
    throw new StockEngineError('QUANTITY_INVALID', 'enteredQuantity');
  }
  if (!whole(input.enteredPricePaise, 0))
    throw new StockEngineError('MONEY_INVALID', 'enteredPricePaise');
  if (!whole(input.mrpPerPackPaise, 1))
    throw new StockEngineError('MONEY_INVALID', 'mrpPerPackPaise');
  const factor = entryFactor(input.enteredUnit, structure);
  const paidUnits = input.enteredQuantity * factor;
  const freeUnits = input.freeQuantity * factor;
  const quantityUnits = paidUnits + freeUnits;
  if (quantityUnits > STOCK_LIMITS.maxUnitsPerLine) {
    throw new StockEngineError('LINE_TOO_LARGE', 'enteredQuantity');
  }
  const lineTotalPaise = input.enteredQuantity * input.enteredPricePaise;
  if (lineTotalPaise > STOCK_LIMITS.maxTotalPaise) {
    throw new StockEngineError('LINE_TOO_LARGE', 'enteredPricePaise');
  }
  const costPerPackPaise = scalePaise(lineTotalPaise, structure.unitsPerPack, quantityUnits);
  return {
    paidUnits,
    freeUnits,
    quantityUnits,
    lineTotalPaise,
    costPerPackPaise,
    mrpPerPackPaise: input.mrpPerPackPaise,
    mrpBelowCost: input.mrpPerPackPaise < costPerPackPaise,
  };
}
