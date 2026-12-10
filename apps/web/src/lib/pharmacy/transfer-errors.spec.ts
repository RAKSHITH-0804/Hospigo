import { staffCopy } from '@/config/staff-copy';
import { transferErrorMessage, transferItemOf } from './transfer-errors';

const copy = staffCopy.pharmacy.transfers.errors;
const fail = (over: Record<string, unknown>) =>
  ({ ok: false, status: 400, code: 'X', ...over }) as Parameters<typeof transferErrorMessage>[0];

describe('transfer error messages', () => {
  it('turns a line field into the item number a person sees', () => {
    expect(transferItemOf('lines.0.medicineId')).toBe(1);
    expect(transferItemOf('lines.12.enteredQuantity')).toBe(13);
    expect(transferItemOf('toBranchId')).toBeNull();
    expect(transferItemOf(undefined)).toBeNull();
  });

  it('uses the copy file for every reason and a calm fallback for a new one', () => {
    expect(transferErrorMessage(fail({ code: 'PHARMACY_INVALID', reason: 'SAME_BRANCH' }))).toBe(
      copy.reasons.SAME_BRANCH,
    );
    expect(transferErrorMessage(fail({ code: 'PHARMACY_INVALID', reason: 'BRAND_NEW' }))).toBe(
      copy.fallback,
    );
    expect(
      transferErrorMessage(
        fail({ code: 'PHARMACY_CONFLICT', status: 409, reason: 'ALREADY_RECEIVED' }),
      ),
    ).toBe(copy.conflicts.ALREADY_RECEIVED);
    expect(transferErrorMessage(fail({ code: 'PHARMACY_CONFLICT', status: 409 }))).toBe(
      copy.fallback,
    );
    expect(transferErrorMessage(fail({ status: 404, code: 'PHARMACY_NOT_FOUND' }))).toBe(
      copy.notFound,
    );
    expect(transferErrorMessage(fail({ status: 403, code: 'FORBIDDEN' }))).toBe(
      staffCopy.errors.forbidden,
    );
  });

  it('says in words that a medicine at negative stock cannot be sent, naming the item', () => {
    const text = transferErrorMessage(
      fail({
        code: 'PHARMACY_CONFLICT',
        status: 409,
        reason: 'NEGATIVE_STOCK',
        field: 'lines.1.medicineId',
      }),
    );
    expect(text).toContain(copy.conflicts.NEGATIVE_STOCK!);
    expect(text).toContain('2');
    expect(copy.conflicts.NEGATIVE_STOCK).toMatch(/Receive the goods first/);
  });

  it('puts the item number in front when the refusal names an item', () => {
    const text = transferErrorMessage(
      fail({
        code: 'PHARMACY_CONFLICT',
        status: 409,
        reason: 'INSUFFICIENT_STOCK',
        field: 'lines.1.quantityUnits',
      }),
    );
    expect(text).toBe(
      staffCopy.pharmacy.stock.errors.itemPrefix
        .replace('{n}', '2')
        .replace('{text}', copy.conflicts.INSUFFICIENT_STOCK!),
    );
  });
});
