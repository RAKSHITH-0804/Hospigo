import { staffCopy } from '@/config/staff-copy';
import type { PatientsApiError } from '@/lib/patients/client';
import { billingErrorMessage } from './billing-errors';
import { gstText, inputOfPaise, paiseOfInput, unitText, unitsOfLevel } from './billing-format';
import { billingUrl, newAttemptKey } from './billing-api';

const err = (over: Partial<PatientsApiError>): PatientsApiError => ({
  ok: false,
  status: 409,
  code: 'PHARMACY_CONFLICT',
  ...over,
});

describe('billing error sentences', () => {
  it('has a sentence for every reason the pharmacy billing API can send', () => {
    const wanted = [
      'PROFILE_MISSING',
      'GST_NOT_SET',
      'INSUFFICIENT_STOCK',
      'NO_SELLABLE_BATCH',
      'STOCK_SHORT_RESTRICTED',
      'BATCH_TOO_NEAR_EXPIRY',
      'PRICE_ABOVE_MRP',
      'REASON_REQUIRED',
      'REGISTER_REQUIRED',
      'REFERENCE_REQUIRED',
      'PAYMENT_EXCEEDS_TOTAL',
      'PAYMENT_EXCEEDS_DUE',
      'CREDIT_NOT_ALLOWED',
      'CREDIT_LIMIT_EXCEEDED',
      'DISCOUNT_NOT_ALLOWED',
      'DISCOUNT_TOO_LARGE',
      'OFFER_STACKING_NOT_ALLOWED',
      'COUPON_INVALID',
      'COUPON_USED_UP',
      'OFFER_IN_USE',
      'SHIFT_REQUIRED',
      'SHIFT_ALREADY_OPEN',
      'COUNTER_BUSY',
      'COUNT_MISSING',
      'DIFFERENCE_REASON_REQUIRED',
      'RETURN_NEEDS_APPROVAL',
      'RETURN_EXCEEDS_SOLD',
      'RETURN_WINDOW_PASSED',
      'REFUND_MISMATCH',
      'IPD_REF_REQUIRED',
      'FORMAT_INVALID',
      'IDEMPOTENCY_KEY_REUSED',
    ];
    for (const reason of wanted) {
      expect({ reason, text: staffCopy.pharmacy.billing.errors.reasons[reason] }).toEqual({
        reason,
        text: expect.any(String),
      });
    }
  });

  it('fills in the numbers of the refusal (stock left, limit, refund due) and money as rupees', () => {
    expect(billingErrorMessage(err({ reason: 'INSUFFICIENT_STOCK', available: 10 }))).toBe(
      'There is not enough stock. Available: 10.',
    );
    expect(billingErrorMessage(err({ reason: 'REFUND_MISMATCH', refundPaise: 10000 }))).toBe(
      'The refund must be exactly ₹100.00.',
    );
    expect(
      billingErrorMessage(
        err({ reason: 'CREDIT_LIMIT_EXCEEDED', limitPaise: 15000, outstandingPaise: 12000 }),
      ),
    ).toContain('₹150.00');
    expect(billingErrorMessage(err({ reason: 'RETURN_WINDOW_PASSED', maxDays: 30 }))).toContain(
      '30 days',
    );
  });

  it('says the wait on a 429, the right words for 403 and 404, and never shows upstream text', () => {
    expect(
      billingErrorMessage(err({ status: 429, code: 'PHARMACY_RATE_LIMITED', retryAfterSec: 20 })),
    ).toContain('20 seconds');
    expect(billingErrorMessage(err({ status: 403, code: 'FORBIDDEN' }))).toBe(
      staffCopy.pharmacy.billing.errors.forbidden,
    );
    expect(billingErrorMessage(err({ status: 404, code: 'PHARMACY_NOT_FOUND' }))).toBe(
      staffCopy.pharmacy.billing.errors.notFound,
    );
    expect(billingErrorMessage(err({ status: 409, reason: 'SOMETHING_NEW' }))).toBe(
      staffCopy.pharmacy.billing.errors.conflictFallback,
    );
    expect(
      billingErrorMessage(err({ status: 400, code: 'PHARMACY_INVALID', reason: 'SOMETHING_NEW' })),
    ).toBe(staffCopy.pharmacy.billing.errors.fallback);
  });
});

describe('billing helpers', () => {
  it('writes units and GST in words', () => {
    expect(unitText('STRIP', 1)).toBe('1 pack');
    expect(unitText('LOOSE', 3)).toBe('3 tablets');
    expect(unitText('BOX', 2)).toBe('2 boxes');
    expect(gstText(1200)).toBe('12%');
    expect(gstText(250)).toBe('2.5%');
    expect(gstText(0)).toBe('0%');
    expect(unitsOfLevel('BOX', 10, 5)).toBe(50);
    expect(unitsOfLevel('BOX', 10, null)).toBeNull();
  });

  it('turns typed rupees into paise and back, refusing anything else', () => {
    expect(paiseOfInput('123.45')).toBe(12345);
    expect(paiseOfInput('123')).toBe(12300);
    expect(paiseOfInput('0.5')).toBe(50);
    for (const bad of ['', 'abc', '1.234', '-5', '1,000', ' '])
      expect(paiseOfInput(bad)).toBeNull();
    expect(inputOfPaise(12345)).toBe('123.45');
    expect(inputOfPaise(12300)).toBe('123');
    expect(inputOfPaise(5)).toBe('0.05');
  });

  it('builds addresses with only the filled query keys and makes keys of the right shape', () => {
    expect(billingUrl('sales', { q: 'a', page: 2, empty: '', none: undefined })).toBe(
      '/api/staff/pharmacy/billing/sales?q=a&page=2',
    );
    const a = newAttemptKey('sale');
    expect(a).toMatch(/^sale-[a-z0-9]{8,}$/);
    expect(a.length).toBeLessThanOrEqual(80);
    expect(newAttemptKey('sale')).not.toBe(a);
  });
});
