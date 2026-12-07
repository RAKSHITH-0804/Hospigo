import { BillingRuleError, objectOf, optionalText, text } from './pharmacy-billing-profile.rules';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';
import type { UnitLevel } from './pharmacy-sale-pricing';
import { SALE_LIMITS } from './pharmacy-sales.rules';

export type ReturnInput = {
  reason: string;
  lines: Array<{
    lineNo: number;
    unit: UnitLevel;
    quantity: number;
    disposition: 'RESTOCK' | 'DAMAGED';
  }>;
  refunds: Array<{ paymentModeId: string; amountPaise: number; referenceNo: string | null }>;
  idempotencyKey: string | null;
};

const whole = (v: unknown, field: string, min: number, max: number): number => {
  if (typeof v !== 'number' || !Number.isInteger(v))
    throw new BillingRuleError(field, 'NUMBER_INVALID');
  if (v < min || v > max) throw new BillingRuleError(field, 'OUT_OF_RANGE');
  return v;
};

export function parseReturn(body: unknown): ReturnInput {
  const r = objectOf(body, ['reason', 'lines', 'refunds', 'idempotencyKey']);
  const reason = text(r.reason ?? '', 'reason', SALE_LIMITS.reasonMax);
  if (reason === '') throw new BillingRuleError('reason', 'REASON_REQUIRED');
  if (!Array.isArray(r.lines) || r.lines.length === 0 || r.lines.length > SALE_LIMITS.maxLines) {
    throw new BillingRuleError('lines', 'LINES_INVALID');
  }
  const lines = r.lines.map((raw, i) => {
    const f = `lines.${i}`;
    const l = objectOf(raw, ['lineNo', 'unit', 'quantity', 'disposition']);
    if (l.unit !== 'LOOSE' && l.unit !== 'STRIP' && l.unit !== 'BOX')
      throw new BillingRuleError(`${f}.unit`, 'UNIT_INVALID');
    const disposition = l.disposition === undefined ? 'RESTOCK' : l.disposition;
    if (disposition !== 'RESTOCK' && disposition !== 'DAMAGED')
      throw new BillingRuleError(`${f}.disposition`, 'DISPOSITION_INVALID');
    return {
      lineNo: whole(l.lineNo, `${f}.lineNo`, 1, SALE_LIMITS.maxLines * 4),
      unit: l.unit as UnitLevel,
      quantity: whole(l.quantity, `${f}.quantity`, 1, SALE_LIMITS.maxQuantity),
      disposition: disposition as 'RESTOCK' | 'DAMAGED',
    };
  });
  if (new Set(lines.map((l) => l.lineNo)).size !== lines.length)
    throw new BillingRuleError('lines', 'LINE_DUPLICATE');
  const refunds = (
    r.refunds === undefined
      ? []
      : Array.isArray(r.refunds)
        ? r.refunds
        : (() => {
            throw new BillingRuleError('refunds', 'LIST_INVALID');
          })()
  ).map((raw: unknown, i: number) => {
    const f = `refunds.${i}`;
    const p = objectOf(raw, ['paymentModeId', 'amountPaise', 'referenceNo']);
    if (typeof p.paymentModeId !== 'string' || !C.idPattern.test(p.paymentModeId))
      throw new BillingRuleError(`${f}.paymentModeId`, 'ID_INVALID');
    return {
      paymentModeId: p.paymentModeId,
      amountPaise: whole(p.amountPaise, `${f}.amountPaise`, 1, SALE_LIMITS.maxMoneyPaise * 10),
      referenceNo: 'referenceNo' in p ? optionalText(p.referenceNo, `${f}.referenceNo`, 60) : null,
    };
  });
  if (refunds.length > SALE_LIMITS.maxPayments) throw new BillingRuleError('refunds', 'TOO_MANY');
  if (
    new Set(refunds.map((p: { paymentModeId: string }) => p.paymentModeId)).size !== refunds.length
  )
    throw new BillingRuleError('refunds', 'PAYMENT_MODE_DUPLICATE');
  const key = r.idempotencyKey === undefined || r.idempotencyKey === null ? null : r.idempotencyKey;
  if (key !== null && typeof key !== 'string')
    throw new BillingRuleError('idempotencyKey', 'KEY_INVALID');
  return { reason, lines, refunds, idempotencyKey: key };
}
