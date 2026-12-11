/**
 * @jest-environment node
 */
import { StockEngineError } from './stock-errors';
import { breakdownUnits, signedBreakdown } from './stock-display';
import {
  daysToExpiry,
  isExpired,
  isNearExpiry,
  lastDayOfMonth,
  parseExpiryInput,
} from './stock-expiry';
import {
  STOCK_LIMITS,
  computeReceiptLine,
  entryFactor,
  scalePaise,
  type PackStructure,
} from './stock-money';
import { financialYearOf } from './stock-time';
import { normalizeBatchNumber } from './stock-engine.service';

const BOX7: PackStructure = { unitsPerPack: 10, packsPerBox: 7 };
const code = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (error) {
    return error instanceof StockEngineError ? error.code : String(error);
  }
  return undefined;
};

describe('the one rounding rule (half up, once)', () => {
  it.each([
    [1000, 1, 3, 333],
    [1000, 2, 3, 667],
    [1000, 3, 3, 1000],
    [1, 1, 2, 1],
    [1, 1, 3, 0],
    [5, 1, 2, 3],
    [0, 7, 9, 0],
    [100_000, 1, 7, 14_286],
    [2_147_483_647, 100_000, 1_000_000, 214_748_365],
  ])('scalePaise(%i x %i / %i) = %i', (amount, num, den, expected) => {
    expect(scalePaise(amount, num, den)).toBe(expected);
  });

  it('a strip of 3 at Rs 10.00: 1 unit is Rs 3.33 and 3 units are exactly Rs 10.00 (one rounding, not three)', () => {
    expect(scalePaise(1000, 1, 3)).toBe(333);
    expect(scalePaise(1000, 3, 3)).toBe(1000);
    expect(scalePaise(1000, 1, 3) * 3).toBe(999);
  });

  it('refuses what is not whole or not positive', () => {
    expect(() => scalePaise(1.5, 1, 2)).toThrow(RangeError);
    expect(() => scalePaise(10, 1, 0)).toThrow(RangeError);
    expect(() => scalePaise(-10, 1, 2)).toThrow(RangeError);
  });
});

describe('entry unit conversion', () => {
  it('BOX = packs per box x units per pack, PACK = units per pack, UNIT = 1', () => {
    expect(entryFactor('BOX', BOX7)).toBe(70);
    expect(entryFactor('PACK', BOX7)).toBe(10);
    expect(entryFactor('UNIT', BOX7)).toBe(1);
  });

  it('a BOX is refused for a medicine with no box level', () => {
    expect(code(() => entryFactor('BOX', { unitsPerPack: 10, packsPerBox: null }))).toBe(
      'ENTRY_UNIT_NOT_AVAILABLE',
    );
  });
});

describe('the arithmetic of a receipt line', () => {
  const line = (over: Partial<Parameters<typeof computeReceiptLine>[1]> = {}) =>
    computeReceiptLine(BOX7, {
      enteredUnit: 'BOX',
      enteredQuantity: 4,
      freeQuantity: 0,
      enteredPricePaise: 100_000,
      mrpPerPackPaise: 20_000,
      ...over,
    });

  it('a box of 7 strips at Rs 1000, 4 boxes = exactly Rs 4000 and 280 units', () => {
    const l = line();
    expect(l.lineTotalPaise).toBe(400_000);
    expect(l.paidUnits).toBe(280);
    expect(l.quantityUnits).toBe(280);
    // the cost of a strip is derived with one rounding: 100000 / 7 = 14285.71 paise
    expect(l.costPerPackPaise).toBe(14_286);
  });

  it('free goods add stock and no cost; the cost per pack is spread over paid plus free units', () => {
    const l = line({ enteredQuantity: 4, freeQuantity: 1 });
    expect(l.lineTotalPaise).toBe(400_000);
    expect(l.paidUnits).toBe(280);
    expect(l.freeUnits).toBe(70);
    expect(l.quantityUnits).toBe(350);
    // 400000 for 35 strips = 11428.57 per strip
    expect(l.costPerPackPaise).toBe(11_429);
  });

  it('entered per PACK and per UNIT', () => {
    const pack = computeReceiptLine(BOX7, {
      enteredUnit: 'PACK',
      enteredQuantity: 12,
      freeQuantity: 0,
      enteredPricePaise: 5_000,
      mrpPerPackPaise: 6_000,
    });
    expect(pack).toMatchObject({
      quantityUnits: 120,
      lineTotalPaise: 60_000,
      costPerPackPaise: 5_000,
    });
    const unit = computeReceiptLine(BOX7, {
      enteredUnit: 'UNIT',
      enteredQuantity: 25,
      freeQuantity: 0,
      enteredPricePaise: 333,
      mrpPerPackPaise: 4_000,
    });
    // 25 x 3.33 = 83.25, exactly 8325 paise; per strip of 10 units: 8325 x 10 / 25 = 3330
    expect(unit).toMatchObject({
      quantityUnits: 25,
      lineTotalPaise: 8_325,
      costPerPackPaise: 3_330,
    });
  });

  it('free goods only: no cost at all', () => {
    const l = line({ enteredQuantity: 0, freeQuantity: 2 });
    expect(l).toMatchObject({ quantityUnits: 140, lineTotalPaise: 0, costPerPackPaise: 0 });
  });

  it('warns (never refuses) when the MRP is below the cost', () => {
    expect(line({ mrpPerPackPaise: 100 }).mrpBelowCost).toBe(true);
    expect(line({ mrpPerPackPaise: 20_000 }).mrpBelowCost).toBe(false);
  });

  it('refuses bad numbers and the caps', () => {
    expect(code(() => line({ enteredQuantity: 0, freeQuantity: 0 }))).toBe('QUANTITY_INVALID');
    expect(code(() => line({ enteredQuantity: 1.5 }))).toBe('QUANTITY_INVALID');
    expect(code(() => line({ enteredQuantity: -1 }))).toBe('QUANTITY_INVALID');
    expect(code(() => line({ enteredPricePaise: -1 }))).toBe('MONEY_INVALID');
    expect(code(() => line({ mrpPerPackPaise: 0 }))).toBe('MONEY_INVALID');
    expect(
      code(() => line({ enteredQuantity: Math.floor(STOCK_LIMITS.maxUnitsPerLine / 70) + 1 })),
    ).toBe('LINE_TOO_LARGE');
    expect(code(() => line({ enteredQuantity: 2, enteredPricePaise: 1_500_000_000 }))).toBe(
      'LINE_TOO_LARGE',
    );
  });

  it('exactly the cap of units per line is accepted', () => {
    const l = computeReceiptLine(
      { unitsPerPack: 1, packsPerBox: null },
      {
        enteredUnit: 'UNIT',
        enteredQuantity: STOCK_LIMITS.maxUnitsPerLine,
        freeQuantity: 0,
        enteredPricePaise: 1,
        mrpPerPackPaise: 5,
      },
    );
    expect(l.quantityUnits).toBe(1_000_000);
  });
});

describe('how a quantity reads on the shelf', () => {
  it('757 tablets, 15 per strip, 10 strips per box = 5 boxes, 0 strips, 7 tablets', () => {
    expect(breakdownUnits(757, 15, 10)).toEqual({ boxes: 5, packs: 0, units: 7 });
  });

  it.each([
    [0, 10, 10, { boxes: 0, packs: 0, units: 0 }],
    [100, 10, 10, { boxes: 1, packs: 0, units: 0 }],
    [99, 10, 10, { boxes: 0, packs: 9, units: 9 }],
    [757, 15, null, { boxes: 0, packs: 50, units: 7 }],
    [5, 1, null, { boxes: 0, packs: 5, units: 0 }],
    [280, 10, 7, { boxes: 4, packs: 0, units: 0 }],
  ])('%i units, %i per pack, box %s', (total, upp, ppb, expected) => {
    expect(breakdownUnits(total, upp, ppb)).toEqual(expected);
  });

  it('refuses nonsense', () => {
    expect(() => breakdownUnits(-1, 10, 10)).toThrow(RangeError);
    expect(() => breakdownUnits(5, 0, null)).toThrow(RangeError);
    expect(() => breakdownUnits(5, 10, 0)).toThrow(RangeError);
  });
});

describe('the expiry convention', () => {
  it('MM/YYYY and YYYY-MM are stored as the last day of the month; an exact date is kept', () => {
    expect(parseExpiryInput('12/2027')).toBe('2027-12-31');
    expect(parseExpiryInput('2/2028')).toBe('2028-02-29');
    expect(parseExpiryInput('02/2027')).toBe('2027-02-28');
    expect(parseExpiryInput('2027-06')).toBe('2027-06-30');
    expect(parseExpiryInput(' 2027-06-15 ')).toBe('2027-06-15');
    expect(lastDayOfMonth(2024, 2)).toBe('2024-02-29');
  });

  it.each([
    '',
    '13/2027',
    '0/2027',
    '2027-13',
    '2027-02-30',
    '12-2027',
    'abc',
    '1999-12',
    '2101-01',
    '2027-6',
    '2027-06-1',
  ])('refuses %p', (input) => {
    expect(code(() => parseExpiryInput(input))).toBe('EXPIRY_INVALID');
  });

  it('sellable THROUGH the expiry date, expired from the next day', () => {
    expect(isExpired('2027-12-31', '2027-12-30')).toBe(false);
    expect(isExpired('2027-12-31', '2027-12-31')).toBe(false);
    expect(isExpired('2027-12-31', '2028-01-01')).toBe(true);
  });

  it('days to expiry and the near-expiry window', () => {
    expect(daysToExpiry('2027-12-31', '2027-12-31')).toBe(0);
    expect(daysToExpiry('2028-01-02', '2027-12-31')).toBe(2);
    expect(daysToExpiry('2027-12-30', '2027-12-31')).toBe(-1);
    expect(isNearExpiry('2027-03-31', '2027-01-01', 90)).toBe(true);
    expect(isNearExpiry('2027-04-02', '2027-01-01', 90)).toBe(false);
    expect(isNearExpiry('2026-12-31', '2027-01-01', 90)).toBe(false);
    expect(isNearExpiry('2027-01-01', '2027-01-01', 90)).toBe(true);
  });
});

describe('financial year and batch numbers', () => {
  it('April to March, as the year it starts in', () => {
    expect(financialYearOf('2026-03-31')).toBe(2025);
    expect(financialYearOf('2026-04-01')).toBe(2026);
    expect(financialYearOf('2026-12-31')).toBe(2026);
    expect(financialYearOf('2027-01-15')).toBe(2026);
  });

  it('a batch number is trimmed and upper case; odd characters and length are refused', () => {
    expect(normalizeBatchNumber('  kl24a/1 ')).toBe('KL24A/1');
    expect(code(() => normalizeBatchNumber(''))).toBe('BATCH_NUMBER_INVALID');
    expect(code(() => normalizeBatchNumber('a'.repeat(41)))).toBe('BATCH_NUMBER_INVALID');
    expect(code(() => normalizeBatchNumber('bad;drop'))).toBe('BATCH_NUMBER_INVALID');
    expect(code(() => normalizeBatchNumber('-leading'))).toBe('BATCH_NUMBER_INVALID');
  });
});

describe('signedBreakdown (negative stock reads as the amount short)', () => {
  it('a positive quantity reads as before, a negative one as the amount short marked negative', () => {
    expect(signedBreakdown(757, 15, 10)).toEqual({ boxes: 5, packs: 0, units: 7 });
    expect(signedBreakdown(-10, 10, null)).toEqual({
      boxes: 0,
      packs: 1,
      units: 0,
      negative: true,
    });
    expect(signedBreakdown(-25, 10, null)).toEqual({
      boxes: 0,
      packs: 2,
      units: 5,
      negative: true,
    });
    expect(signedBreakdown(0, 10, null)).toEqual({ boxes: 0, packs: 0, units: 0 });
  });
});
