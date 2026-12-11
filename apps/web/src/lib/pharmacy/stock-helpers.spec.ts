import {
  checkLine,
  checkLines,
  newLine,
  sentLineRows,
  withMedicine,
  wholeNumber,
  type LineDraft,
  type PickedMedicine,
} from './receive-draft';
import { stockErrorMessage, itemNumberOf } from './stock-errors';
import {
  breakdownText,
  dateText,
  entryUnitsFor,
  entryUnitWord,
  totalUnitsText,
} from './stock-format';
import { staffCopy } from '@/config/staff-copy';

const strip: PickedMedicine = {
  id: 'm1',
  code: 'PCM500',
  name: 'Paracetamol 500 mg',
  active: true,
  unit: 'TABLET',
  packUnit: 'STRIP',
  packsPerBox: 10,
  unitsPerPack: 15,
};
const bottle: PickedMedicine = { ...strip, id: 'm2', packUnit: 'BOTTLE', packsPerBox: null };

const filled = (over: Partial<LineDraft> = {}): LineDraft => ({
  ...newLine(),
  medicine: strip,
  batchNumber: ' B1 ',
  expiry: '12/2027',
  enteredUnit: 'BOX',
  quantity: '4',
  free: '',
  price: '1000',
  mrp: '150.50',
  ...over,
});

describe('breakdownText and friends (the shared stock words)', () => {
  it('a negative stock reads as the amount short with a minus sign (packs plus loose tablets kept)', () => {
    const strip = { unit: 'TABLET', packUnit: 'STRIP', unitsPerPack: 10, packsPerBox: null };
    expect(breakdownText({ boxes: 0, packs: 2, units: 5, negative: true }, strip)).toBe(
      '−2 strips · 5 tablets',
    );
    expect(breakdownText({ boxes: 0, packs: 0, units: 10, negative: true }, strip)).toBe(
      '−10 tablets',
    );
  });

  it('757 tablets with 15 per strip and 10 strips per box reads 5 boxes · 7 tablets', () => {
    expect(breakdownText({ boxes: 5, packs: 0, units: 7 }, strip)).toBe('5 boxes · 7 tablets');
  });
  it('one box is singular, zero stock still says what it counts', () => {
    expect(breakdownText({ boxes: 1, packs: 1, units: 0 }, strip)).toBe('1 box · 1 strip');
    expect(breakdownText({ boxes: 0, packs: 0, units: 0 }, strip)).toBe('0 tablets');
  });
  it('units without a plural (ml) stay as they are', () => {
    expect(breakdownText({ boxes: 0, packs: 0, units: 30 }, { ...bottle, unit: 'ML' })).toBe(
      '30 ml',
    );
  });
  it('a medicine with no codes falls back to calm default words', () => {
    const bare = { unit: null, packUnit: null, packsPerBox: null, unitsPerPack: 1 };
    expect(breakdownText({ boxes: 0, packs: 2, units: 1 }, bare)).toBe('2 packs · 1 unit');
  });
  it('total units uses Indian grouping and the unit word', () => {
    expect(totalUnitsText(120000, strip)).toBe('1,20,000 tablets in all');
  });
  it('dates are formatted as text (no time zone can move the day)', () => {
    expect(dateText('2027-12-31')).toBe('31/12/2027');
    expect(dateText('not a date')).toBe('not a date');
  });
  it('the box level is offered only when the medicine has one', () => {
    expect(entryUnitsFor(strip)).toEqual(['BOX', 'PACK', 'UNIT']);
    expect(entryUnitsFor(bottle)).toEqual(['PACK', 'UNIT']);
    expect(entryUnitWord('BOX', strip)).toBe(staffCopy.pharmacy.stock.box);
    expect(entryUnitWord('PACK', strip)).toBe('strip');
    expect(entryUnitWord('UNIT', strip)).toBe('tablet');
  });
});

describe('the receive form helper', () => {
  it('turns typed text into the API line (rupees to paise, blank free quantity is 0)', () => {
    const result = checkLine(filled());
    expect(result).toEqual({
      ok: true,
      input: {
        medicineId: 'm1',
        batchNumber: 'B1',
        expiry: '12/2027',
        enteredUnit: 'BOX',
        enteredQuantity: 4,
        freeQuantity: 0,
        enteredPricePaise: 100000,
        mrpPerPackPaise: 15050,
      },
    });
  });

  it('a price of 0 is allowed (free goods), an MRP of 0 is not', () => {
    expect(checkLine(filled({ price: '0' })).ok).toBe(true);
    expect(checkLine(filled({ mrp: '0' }))).toEqual({ ok: false, reason: 'money' });
  });

  it('refuses fractions, text and zero for quantities, and bad money text', () => {
    expect(checkLine(filled({ quantity: '1.5' }))).toEqual({ ok: false, reason: 'numbers' });
    expect(checkLine(filled({ quantity: '0' }))).toEqual({ ok: false, reason: 'numbers' });
    expect(checkLine(filled({ free: 'x' }))).toEqual({ ok: false, reason: 'numbers' });
    expect(checkLine(filled({ price: '12,50' }))).toEqual({ ok: false, reason: 'money' });
    expect(checkLine(filled({ price: '-5' }))).toEqual({ ok: false, reason: 'money' });
  });

  it('a line with no medicine, batch or expiry is incomplete; a line with nothing typed is empty', () => {
    expect(checkLine(filled({ medicine: null }))).toEqual({ ok: false, reason: 'incomplete' });
    expect(checkLine(filled({ batchNumber: '  ' }))).toEqual({ ok: false, reason: 'incomplete' });
    expect(checkLine(newLine())).toEqual({ ok: false, reason: 'empty' });
  });

  it('wholeNumber reads digits only', () => {
    expect(wholeNumber('12', null)).toBe(12);
    expect(wholeNumber('', 0)).toBe(0);
    expect(wholeNumber('', null)).toBeNull();
    expect(wholeNumber('1e3', null)).toBeNull();
    expect(wholeNumber('99999999', null)).toBeNull();
  });

  it('checkLines drops empty rows, names the first bad row, and needs at least one line', () => {
    expect(checkLines([newLine()])).toEqual({ ok: false, reason: 'none' });
    const bad = checkLines([newLine(), filled(), filled({ quantity: '0' })]);
    expect(bad).toEqual({ ok: false, reason: 'numbers', lineNo: 3 });
    const good = checkLines([newLine(), filled()]);
    expect(good.ok && good.lines).toHaveLength(1);
  });

  it('sentLineRows maps the API item numbers back to the form rows', () => {
    expect(sentLineRows([newLine(), filled(), newLine(), filled()])).toEqual([1, 3]);
  });

  it('picking a medicine without a box level moves a BOX choice back to PACK', () => {
    expect(withMedicine(filled({ enteredUnit: 'BOX' }), bottle).enteredUnit).toBe('PACK');
    expect(withMedicine(filled({ enteredUnit: 'UNIT' }), bottle).enteredUnit).toBe('UNIT');
  });
});

describe('stockErrorMessage', () => {
  const copy = staffCopy.pharmacy.stock.errors;
  const err = (over: Record<string, unknown>) =>
    ({ ok: false, status: 409, code: 'PHARMACY_CONFLICT', ...over }) as never;

  it('maps a conflict reason to its sentence and never shows upstream text', () => {
    expect(stockErrorMessage(err({ reason: 'DUPLICATE_INVOICE' }))).toBe(
      copy.conflicts.DUPLICATE_INVOICE,
    );
    expect(stockErrorMessage(err({ reason: 'SOMETHING_NEW' }))).toBe(copy.conflictFallback);
  });

  it('names the item for a line field and maps API line numbers through the sent rows', () => {
    const e = err({
      status: 400,
      code: 'PHARMACY_INVALID',
      reason: 'EXPIRY_INVALID',
      field: 'lines.1.expiry',
    });
    expect(itemNumberOf('lines.1.expiry')).toBe(2);
    expect(stockErrorMessage(e)).toBe(`Item 2: ${copy.reasons.EXPIRY_INVALID}`);
    expect(stockErrorMessage(e, [0, 3])).toBe(`Item 4: ${copy.reasons.EXPIRY_INVALID}`);
  });

  it('a missing record is the calm not-found sentence', () => {
    expect(stockErrorMessage(err({ status: 404, code: 'PHARMACY_NOT_FOUND' }))).toBe(copy.notFound);
  });
});
