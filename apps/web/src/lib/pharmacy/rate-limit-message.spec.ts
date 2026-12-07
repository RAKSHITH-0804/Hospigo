import type { PatientsApiError } from '@/lib/patients/client';
import { actionErrorMessage } from './actions-errors';
import { pharmacyErrorMessage, rateLimitMessage } from './errors';
import { poErrorMessage } from './po-errors';
import { rxErrorMessage } from './rx-format';
import { stockErrorMessage } from './stock-errors';
import { supplierErrorMessage } from './supplier-errors';
import { transferErrorMessage } from './transfer-errors';

const limited = (over: Partial<PatientsApiError> = {}): PatientsApiError => ({
  ok: false,
  status: 429,
  code: 'PHARMACY_RATE_LIMITED',
  retryAfterSec: 42,
  ...over,
});

describe('Pharmacy: a request that was too fast says so, clearly, on every screen', () => {
  it('names how long to wait when the API said so, and says "a minute" when it did not', () => {
    expect(rateLimitMessage(limited())).toBe(
      'Too many requests in a short time. Wait 42 seconds and try again.',
    );
    expect(rateLimitMessage(limited({ retryAfterSec: undefined }))).toBe(
      'Too many requests in a short time. Wait a minute and try again.',
    );
    expect(rateLimitMessage(limited({ retryAfterSec: 0 }))).toContain('a minute');
  });

  it('is recognised by the status alone (a proxy may drop the code) and ignores everything else', () => {
    expect(rateLimitMessage(limited({ code: 'UNKNOWN' }))).toContain('42 seconds');
    expect(rateLimitMessage({ ok: false, status: 400, code: 'PHARMACY_INVALID' })).toBeNull();
    expect(rateLimitMessage({ ok: false, status: 409, code: 'PHARMACY_CONFLICT' })).toBeNull();
  });

  it('every Pharmacy error sentence starts with it, never the bare unknown error', () => {
    const e = limited();
    const want = rateLimitMessage(e);
    for (const fn of [
      pharmacyErrorMessage,
      supplierErrorMessage,
      transferErrorMessage,
      actionErrorMessage,
      rxErrorMessage,
      (x: PatientsApiError) => poErrorMessage(x, []),
      (x: PatientsApiError) => stockErrorMessage(x, []),
    ]) {
      expect(fn(e)).toBe(want);
    }
  });
});
