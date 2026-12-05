import { staffCopy } from '@/config/staff-copy';
import { expiresText, marksFor, rxErrorMessage } from './rx-format';

const copy = staffCopy.pharmacy.rx;

describe('prescription inbox helpers', () => {
  it('words the days left', () => {
    expect(expiresText(3)).toBe('Expires in 3 days');
    expect(expiresText(1)).toBe('Expires tomorrow');
    expect(expiresText(0)).toBe('Expires today');
    expect(expiresText(-2)).toBe('Expired');
  });

  it('offers only the marks that make sense', () => {
    expect(marksFor('PENDING', 'OPEN')).toEqual(['NOT_TAKEN', 'BOUGHT_OUTSIDE']);
    expect(marksFor('NOT_TAKEN', 'OPEN')).toEqual(['BOUGHT_OUTSIDE', 'PENDING']);
    expect(marksFor('BOUGHT_OUTSIDE', 'COMPLETED')).toEqual(['NOT_TAKEN', 'PENDING']);
    for (const status of ['GIVEN', 'PARTLY_GIVEN', 'EXPIRED'] as const) {
      expect(marksFor(status, 'OPEN')).toEqual([]);
    }
    expect(marksFor('PENDING', 'EXPIRED')).toEqual([]);
  });

  it('turns refusals into calm sentences and never shows upstream text', () => {
    const fail = (over: Record<string, unknown>) =>
      ({ ok: false, status: 400, code: 'X', ...over }) as Parameters<typeof rxErrorMessage>[0];
    expect(rxErrorMessage(fail({ status: 404, code: 'PHARMACY_NOT_FOUND' }))).toBe(
      copy.errors.notFound,
    );
    expect(rxErrorMessage(fail({ code: 'PHARMACY_INVALID', reason: 'STATE_INVALID' }))).toBe(
      copy.errors.reasons.STATE_INVALID,
    );
    expect(rxErrorMessage(fail({ code: 'PHARMACY_INVALID', reason: 'SOMETHING_NEW' }))).toBe(
      copy.errors.fallback,
    );
    expect(
      rxErrorMessage(fail({ code: 'PHARMACY_CONFLICT', reason: 'PRESCRIPTION_EXPIRED' })),
    ).toBe(copy.errors.conflicts.PRESCRIPTION_EXPIRED);
    expect(rxErrorMessage(fail({ code: 'PHARMACY_CONFLICT', reason: 'NEW' }))).toBe(
      copy.errors.fallback,
    );
    expect(rxErrorMessage(fail({ code: 'FORBIDDEN', status: 403 }))).toBe(
      staffCopy.errors.forbidden,
    );
  });
});
