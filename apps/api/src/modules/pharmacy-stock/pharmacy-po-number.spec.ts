import {
  PO_NUMBER_FORMAT_DEFAULT,
  financialYearLabel,
  formatPoNumber,
  isValidPoFormat,
} from './pharmacy-po-number';

describe('purchase order number format', () => {
  it('the default is PO/{FY}/{SEQ}', () => {
    expect(PO_NUMBER_FORMAT_DEFAULT).toBe('PO/{FY}/{SEQ}');
    expect(isValidPoFormat(PO_NUMBER_FORMAT_DEFAULT)).toBe(true);
  });

  it('labels the financial year and pads the running number', () => {
    expect(financialYearLabel(2026)).toBe('2026-27');
    expect(financialYearLabel(2099)).toBe('2099-00');
    expect(formatPoNumber('PO/{FY}/{SEQ}', 2026, 12)).toBe('PO/2026-27/00012');
    expect(formatPoNumber('ORD-{SEQ:3}/{FY}', 2026, 7)).toBe('ORD-007/2026-27');
    expect(formatPoNumber('P{SEQ:1}', 2026, 123456)).toBe('P123456');
    expect(formatPoNumber('{FY}-{SEQ:8}', 2027, 1)).toBe('2027-28-00000001');
  });

  it.each(['PO/{FY}/{SEQ}', 'ORD-{SEQ:4}', '{SEQ}/{FY}', 'a.b_c-{SEQ:2}'])('accepts %s', (f) => {
    expect(isValidPoFormat(f)).toBe(true);
  });

  it.each([
    '',
    'PO',
    'PO/{FY}',
    'PO/{SEQ}/{SEQ}',
    'PO/{YEAR}/{SEQ}',
    'PO {SEQ}',
    'PO/{SEQ:9}',
    'PO/{SEQ:0}',
    'PO/{SEQ',
    'PO/SEQ}',
    'PO/{{SEQ}}',
    'x'.repeat(41) + '{SEQ}',
    'PO/{SEQ}é',
    'PO/{SEQ};',
    7,
    null,
    undefined,
  ])('refuses %p', (f) => {
    expect(isValidPoFormat(f as never)).toBe(false);
  });
});
