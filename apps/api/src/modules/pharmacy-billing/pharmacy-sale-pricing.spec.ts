import {
  divRound,
  listAmount,
  listUnitPrice,
  roundBill,
  splitGst,
  spreadAmount,
  unitsOfLevel,
} from './pharmacy-sale-pricing';
import { minSellableExpiry } from './pharmacy-expiry-window';

describe('pharmacy bill arithmetic (pure, integer paise)', () => {
  it('divRound rounds half up and never loses a paisa on big numbers', () => {
    expect(divRound(5, 2)).toBe(3);
    expect(divRound(4, 3)).toBe(1);
    expect(divRound(1, 3)).toBe(0);
    expect(divRound(2_000_000_000, 7)).toBe(285_714_286);
  });

  it('levels: loose is 1, a strip is the units per pack, a box needs packs per box', () => {
    expect(unitsOfLevel('LOOSE', 10, 5)).toBe(1);
    expect(unitsOfLevel('STRIP', 10, 5)).toBe(10);
    expect(unitsOfLevel('BOX', 10, 5)).toBe(50);
    expect(unitsOfLevel('BOX', 10, null)).toBeNull();
  });

  it('loose price = pack MRP / units per pack, rounded per line, not per unit', () => {
    // a strip of 15 at 100.00: one tablet is 6.666..; 15 tablets are exactly 100.00; 7 tablets 46.67
    expect(listAmount(10_000, 15, 15)).toBe(10_000);
    expect(listAmount(10_000, 15, 7)).toBe(4_667);
    expect(listAmount(10_000, 15, 1)).toBe(667);
    expect(listUnitPrice(10_000, 15, 15)).toBe(10_000);
  });

  it('GST is inside the MRP: rate + GST = amount, for every rate and amount', () => {
    for (const bp of [0, 500, 1200, 1800, 2800]) {
      for (let amount = 0; amount <= 3000; amount += 7) {
        const r = splitGst(amount, 0, bp, true);
        expect(r.taxable + r.gst).toBe(amount);
        expect(r.total).toBe(amount);
        expect(r.gst).toBeGreaterThanOrEqual(0);
      }
    }
    expect(splitGst(11_200, 0, 1200, true)).toEqual({ taxable: 10_000, gst: 1_200, total: 11_200 });
    expect(splitGst(10_000, 0, 0, true)).toEqual({ taxable: 10_000, gst: 0, total: 10_000 });
  });

  it('GST after discount (default) takes less GST; GST before discount keeps the full price GST', () => {
    expect(splitGst(11_200, 1_120, 1200, true)).toEqual({
      taxable: 9_000,
      gst: 1_080,
      total: 10_080,
    });
    expect(splitGst(11_200, 1_120, 1200, false)).toEqual({
      taxable: 8_880,
      gst: 1_200,
      total: 10_080,
    });
    for (const on of [true, false]) {
      const r = splitGst(9_999, 1_234, 1800, on);
      expect(r.taxable + r.gst).toBe(r.total);
      expect(r.total).toBe(9_999 - 1_234);
    }
  });

  it('round off is on the bill total only: none, nearest rupee, down', () => {
    expect(roundBill(12_345, 'NONE')).toEqual({ total: 12_345, roundOff: 0 });
    expect(roundBill(12_349, 'NEAREST')).toEqual({ total: 12_300, roundOff: -49 });
    expect(roundBill(12_350, 'NEAREST')).toEqual({ total: 12_400, roundOff: 50 });
    expect(roundBill(12_399, 'DOWN')).toEqual({ total: 12_300, roundOff: -99 });
    expect(roundBill(12_300, 'DOWN')).toEqual({ total: 12_300, roundOff: 0 });
    expect(roundBill(0, 'NEAREST')).toEqual({ total: 0, roundOff: 0 });
  });

  it('the first sellable expiry day follows the stop window', () => {
    expect(minSellableExpiry('2026-12-05', 3)).toBe('2027-03-06');
    expect(minSellableExpiry('2026-12-05', 0)).toBe('2026-12-05');
  });

  it('spreadAmount gives out every paisa, never more than a line can take, in proportion to the room', () => {
    expect(spreadAmount(100, [300, 100])).toEqual([75, 25]);
    expect(spreadAmount(8, [3, 3, 3]).reduce((n, x) => n + x, 0)).toBe(8);
    expect(spreadAmount(8, [3, 3, 3]).every((x) => x <= 3)).toBe(true);
    expect(spreadAmount(0, [5, 5])).toEqual([0, 0]);
    expect(spreadAmount(10, [10, 0])).toEqual([10, 0]);
    expect(() => spreadAmount(11, [5, 5])).toThrow();
    for (let total = 0; total <= 29; total += 1) {
      const caps = [7, 13, 9];
      const out = spreadAmount(total, caps);
      expect(out.reduce((n, x) => n + x, 0)).toBe(total);
      out.forEach((x, i) => expect(x).toBeLessThanOrEqual(caps[i]!));
    }
  });
});
