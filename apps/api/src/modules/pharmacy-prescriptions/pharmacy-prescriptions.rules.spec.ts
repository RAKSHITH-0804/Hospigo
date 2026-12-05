import {
  addDays,
  expiresInDays,
  isMarkable,
  lineStatus,
  maskPhone,
  parseSearch,
  prescriptionStatus,
} from './pharmacy-prescriptions.rules';

describe('prescription inbox rules', () => {
  it('moves dates by whole days across months and years', () => {
    expect(addDays('2026-12-05', -3)).toBe('2026-12-02');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('counts days left: 3 on the day, 0 on the last day, negative after', () => {
    expect(expiresInDays('2026-12-05', 3, '2026-12-05')).toBe(3);
    expect(expiresInDays('2026-12-05', 3, '2026-12-08')).toBe(0);
    expect(expiresInDays('2026-12-05', 3, '2026-12-09')).toBe(-1);
    expect(expiresInDays('2026-12-30', 3, '2027-01-02')).toBe(0);
  });

  it('a pending line of an expired prescription is Expired; marks stay as they are', () => {
    expect(lineStatus(undefined, false)).toBe('PENDING');
    expect(lineStatus(undefined, true)).toBe('EXPIRED');
    expect(lineStatus('PENDING', true)).toBe('EXPIRED');
    expect(lineStatus('BOUGHT_OUTSIDE', true)).toBe('BOUGHT_OUTSIDE');
    expect(lineStatus('PARTLY_GIVEN', true)).toBe('PARTLY_GIVEN');
  });

  it('works out the prescription state from its lines', () => {
    expect(prescriptionStatus([undefined, undefined], false)).toBe('OPEN');
    expect(prescriptionStatus(['NOT_TAKEN', undefined], false)).toBe('OPEN');
    expect(prescriptionStatus(['GIVEN', undefined], false)).toBe('PARTLY_DISPENSED');
    expect(prescriptionStatus(['PARTLY_GIVEN'], false)).toBe('PARTLY_DISPENSED');
    expect(prescriptionStatus(['GIVEN', 'NOT_TAKEN', 'BOUGHT_OUTSIDE'], false)).toBe('COMPLETED');
    expect(prescriptionStatus(['GIVEN', 'NOT_TAKEN'], true)).toBe('COMPLETED');
    expect(prescriptionStatus(['GIVEN', undefined], true)).toBe('EXPIRED');
    expect(prescriptionStatus([], false)).toBe('OPEN');
  });

  it('masks a phone but keeps the last four digits', () => {
    expect(maskPhone('9876543210')).toBe('••••••3210');
    expect(maskPhone('+91 98765-43210')).toBe('••••••••3210');
    expect(maskPhone('123')).toBe('123');
    expect(maskPhone('')).toBeNull();
    expect(maskPhone(null)).toBeNull();
    expect(maskPhone('abc')).toBeNull();
  });

  it('reads a search as a name, a phone, a token or nothing', () => {
    expect(parseSearch(undefined)).toBeNull();
    expect(parseSearch('   ')).toBeNull();
    expect(parseSearch('Asha Rao')).toMatchObject({
      q: 'Asha Rao',
      phoneDigits: null,
      tokenNo: null,
    });
    expect(parseSearch('98765 43210')).toMatchObject({ phoneDigits: '9876543210' });
    expect(parseSearch('98')).toMatchObject({ phoneDigits: null, tokenNo: 98 });
    expect(parseSearch('T12')).toMatchObject({ tokenNo: 12, phoneDigits: null });
    expect(parseSearch('t-7')).toMatchObject({ tokenNo: 7 });
    expect(parseSearch('Asha 12')).toMatchObject({ tokenNo: null });
  });

  it('wildcard characters never match anything', () => {
    expect(parseSearch('%')).toMatchObject({ matchesNothing: true });
    expect(parseSearch('_ %')).toMatchObject({ matchesNothing: true });
    expect(parseSearch('50%')?.q).toBe('50');
    expect(parseSearch('a_b')?.q).toBe('ab');
    expect(parseSearch('x'.repeat(500))?.q).toHaveLength(60);
  });

  it('only Not taken, Bought outside and Pending can be marked now', () => {
    for (const ok of ['PENDING', 'NOT_TAKEN', 'BOUGHT_OUTSIDE']) expect(isMarkable(ok)).toBe(true);
    for (const no of ['GIVEN', 'PARTLY_GIVEN', 'EXPIRED', '', null, undefined, 3]) {
      expect(isMarkable(no)).toBe(false);
    }
  });
});
