import { staffCopy } from '@/config/staff-copy';
import { actionErrorMessage, actionItemOf } from './actions-errors';

const copy = staffCopy.pharmacy.actions.errors;
const fail = (over: Record<string, unknown>) =>
  ({ ok: false, status: 400, code: 'X', ...over }) as Parameters<typeof actionErrorMessage>[0];

describe('stock change error messages', () => {
  it('turns a line field into the item number a person sees', () => {
    expect(actionItemOf('lines.0.batchId')).toBe(1);
    expect(actionItemOf('lines.12.quantityUnits')).toBe(13);
    expect(actionItemOf('reason')).toBeNull();
    expect(actionItemOf(undefined)).toBeNull();
  });

  it('uses the copy file for every reason, with the item number, and a calm fallback for a new one', () => {
    expect(actionErrorMessage(fail({ code: 'PHARMACY_INVALID', reason: 'REQUIRED' }))).toBe(
      copy.reasons.REQUIRED,
    );
    expect(actionErrorMessage(fail({ code: 'PHARMACY_INVALID', reason: 'BRAND_NEW' }))).toBe(
      copy.fallback,
    );
    expect(
      actionErrorMessage(
        fail({
          code: 'PHARMACY_CONFLICT',
          status: 409,
          reason: 'INSUFFICIENT_STOCK',
          field: 'lines.1.quantityUnits',
        }),
      ),
    ).toBe(
      staffCopy.pharmacy.stock.errors.itemPrefix
        .replace('{n}', '2')
        .replace('{text}', copy.conflicts.INSUFFICIENT_STOCK!),
    );
    expect(actionErrorMessage(fail({ code: 'PHARMACY_CONFLICT', status: 409 }))).toBe(
      copy.fallback,
    );
    expect(actionErrorMessage(fail({ code: 'PHARMACY_NOT_FOUND', status: 404 }))).toBe(
      copy.notFound,
    );
  });

  it('has a sentence for every reason the API can send', () => {
    for (const reason of [
      'NOT_EXPIRED',
      'NOTHING_TO_DISPOSE',
      'AUDIT_ALREADY_OPEN',
      'NOTHING_TO_COUNT',
      'TOO_MANY_BATCHES',
      'AUDIT_NOT_OPEN',
      'NOTHING_COUNTED',
      'STOCK_MOVED_SINCE_COUNT',
      'IDEMPOTENCY_KEY_REUSED',
    ]) {
      expect(copy.conflicts[reason]).toBeTruthy();
    }
  });
});
