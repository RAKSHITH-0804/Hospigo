import { staffCopy } from '@/config/staff-copy';
import { poErrorMessage, poItemOf } from './po-errors';

const copy = staffCopy.pharmacy.orders.errors;
const fail = (over: Record<string, unknown>) =>
  ({ ok: false, status: 400, code: 'X', ...over }) as Parameters<typeof poErrorMessage>[0];

describe('purchase order error messages', () => {
  it('turns a line field into the item number a person sees', () => {
    expect(poItemOf('lines.0.medicineId')).toBe(1);
    expect(poItemOf('lines.11.enteredQuantity')).toBe(12);
    expect(poItemOf('supplierId')).toBeNull();
    expect(poItemOf(undefined)).toBeNull();
  });

  it('uses the orders copy first, then the stock copy, then a calm fallback', () => {
    expect(poErrorMessage(fail({ code: 'PHARMACY_INVALID', reason: 'DUPLICATE_MEDICINE' }))).toBe(
      copy.reasons.DUPLICATE_MEDICINE,
    );
    // a reason only the receipt copy knows (the delivery uses the receipt rules)
    expect(poErrorMessage(fail({ code: 'PHARMACY_INVALID', reason: 'BATCH_NUMBER_INVALID' }))).toBe(
      staffCopy.pharmacy.stock.errors.reasons.BATCH_NUMBER_INVALID,
    );
    expect(poErrorMessage(fail({ code: 'PHARMACY_INVALID', reason: 'NEVER_SEEN' }))).toBe(
      copy.fallback,
    );
    expect(
      poErrorMessage(fail({ code: 'PHARMACY_CONFLICT', status: 409, reason: 'OVER_RECEIPT' })),
    ).toBe(copy.conflicts.OVER_RECEIPT);
    expect(
      poErrorMessage(fail({ code: 'PHARMACY_CONFLICT', status: 409, reason: 'NEVER_SEEN' })),
    ).toBe(copy.fallback);
    expect(poErrorMessage(fail({ status: 404, code: 'PHARMACY_NOT_FOUND' }))).toBe(copy.notFound);
    expect(poErrorMessage(fail({ status: 403, code: 'FORBIDDEN' }))).toBe(
      staffCopy.errors.forbidden,
    );
  });

  it('puts the item number in front, mapped back to the rows of the form when rows were left out', () => {
    const error = fail({
      code: 'PHARMACY_CONFLICT',
      status: 409,
      reason: 'OVER_RECEIPT',
      field: 'lines.1.enteredQuantity',
    });
    const text = copy.conflicts.OVER_RECEIPT!;
    const prefix = staffCopy.pharmacy.stock.errors.itemPrefix;
    expect(poErrorMessage(error)).toBe(prefix.replace('{n}', '2').replace('{text}', text));
    // the second row sent was the fourth row of the form
    expect(poErrorMessage(error, [0, 3])).toBe(prefix.replace('{n}', '4').replace('{text}', text));
  });
});
