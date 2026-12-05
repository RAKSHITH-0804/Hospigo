import {
  expiryOf,
  parseOpeningRow,
  rawText,
  rupeesToPaise,
  type OpeningCells,
} from './opening-stock.rules';

const TODAY = '2026-12-05';
const cells = (over: Partial<OpeningCells> = {}): OpeningCells => ({
  code: 'PARA500',
  batch: 'ab-12',
  expiry: '2030-12-31',
  quantity: 3,
  unit: null,
  cost: 25.5,
  mrp: '40',
  ...over,
});

describe('opening stock row rules', () => {
  it('reads a good row: batch upper case, empty unit means PACK, rupees become paise', () => {
    expect(parseOpeningRow(cells(), TODAY)).toEqual({
      ok: true,
      code: 'PARA500',
      batchNumber: 'AB-12',
      expiryDate: '2030-12-31',
      enteredUnit: 'PACK',
      enteredQuantity: 3,
      enteredPricePaise: 2550,
      mrpPerPackPaise: 4000,
    });
  });

  it.each([
    ['2030-12-31', '2030-12-31'],
    ['31/12/2030', '2030-12-31'],
    ['1-2-2030', '2030-02-01'],
    ['02/2028', '2028-02-29'],
    ['2029-02', '2029-02-28'],
    [new Date('2031-05-06T00:00:00Z'), '2031-05-06'],
  ])('expiry %s', (input, want) => {
    expect(expiryOf(input as never)).toBe(want);
  });

  it.each(['', 'soon', '2030-13-01', '31/02/2030', '99/9999', 12345])(
    'expiry %p is refused',
    (input) => {
      expect(expiryOf(input as never)).toBeNull();
    },
  );

  it('expired stock is refused with its own reason, today still counts', () => {
    expect(parseOpeningRow(cells({ expiry: '2026-12-04' }), TODAY)).toEqual({
      ok: false,
      code: 'EXPIRED',
      field: 'expiry',
    });
    expect(parseOpeningRow(cells({ expiry: '2026-12-05' }), TODAY).ok).toBe(true);
  });

  it.each([
    [{ code: null }, 'CODE_REQUIRED', 'code'],
    [{ batch: '' }, 'BATCH_NUMBER_INVALID', 'batch'],
    [{ batch: '=cmd|x' }, 'BATCH_NUMBER_INVALID', 'batch'],
    [{ quantity: 0 }, 'QUANTITY_INVALID', 'quantity'],
    [{ quantity: 1.5 }, 'QUANTITY_INVALID', 'quantity'],
    [{ quantity: '-3' }, 'QUANTITY_INVALID', 'quantity'],
    [{ unit: 'carton' }, 'UNIT_INVALID', 'unit'],
    [{ cost: '12.345' }, 'COST_INVALID', 'cost'],
    [{ cost: -1 }, 'COST_INVALID', 'cost'],
    [{ cost: 'abc' }, 'COST_INVALID', 'cost'],
    [{ mrp: 0 }, 'MRP_INVALID', 'mrp'],
    [{ mrp: null }, 'MRP_INVALID', 'mrp'],
    [{ cost: { formula: true } }, 'FORMULA_NOT_ALLOWED', 'cost'],
    [{ code: { error: true } }, 'FORMULA_NOT_ALLOWED', 'code'],
  ] as const)('refuses %j as %s', (over, code, field) => {
    expect(parseOpeningRow(cells(over as Partial<OpeningCells>), TODAY)).toEqual({
      ok: false,
      code,
      field,
    });
  });

  it('accepts unit words in any case and a zero cost', () => {
    const r = parseOpeningRow(cells({ unit: ' box ', cost: 0 }), TODAY);
    expect(r).toMatchObject({ ok: true, enteredUnit: 'BOX', enteredPricePaise: 0 });
  });

  it('rupees to paise: exact, at most two decimals, no exponent, no huge values', () => {
    expect(rupeesToPaise(0.1)).toBe(10);
    expect(rupeesToPaise('Rs. 1,250.5')).toBe(125050);
    expect(rupeesToPaise('₹3')).toBe(300);
    expect(rupeesToPaise(1e21)).toBeNull();
    expect(rupeesToPaise('99999999999')).toBeNull();
    expect(rupeesToPaise('21474837')).toBeNull();
    expect(rupeesToPaise('')).toBeNull();
  });

  it('rawText keeps what was typed and drops formulas', () => {
    expect(rawText(null)).toBe('');
    expect(rawText({ formula: true })).toBe('');
    expect(rawText(new Date('2030-01-02T00:00:00Z'))).toBe('2030-01-02');
    expect(rawText('x'.repeat(500))).toHaveLength(200);
  });
});
