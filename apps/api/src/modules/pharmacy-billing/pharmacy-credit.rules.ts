import { BillingRuleError, objectOf, optionalText, text } from './pharmacy-billing-profile.rules';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';
import { SALE_LIMITS } from './pharmacy-sales.rules';

const idOf = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !C.idPattern.test(v))
    throw new BillingRuleError(field, 'ID_INVALID');
  return v;
};
const money = (v: unknown, field: string): number => {
  if (
    typeof v !== 'number' ||
    !Number.isInteger(v) ||
    v < 0 ||
    v > SALE_LIMITS.maxMoneyPaise * 100
  ) {
    throw new BillingRuleError(field, 'MONEY_INVALID');
  }
  return v;
};
const phoneOf = (v: unknown, field: string): string | null => {
  const t = optionalText(v, field, 20);
  if (t !== null && !/^[0-9+() -]{5,20}$/.test(t))
    throw new BillingRuleError(field, 'PHONE_INVALID');
  return t;
};

export type CustomerCreate = {
  name: string;
  phone: string | null;
  customerType: 'WALK_IN' | 'OPD_PATIENT' | 'STAFF' | 'IPD';
  patientId: string | null;
  staffUserId: string | null;
  ipdRef: string | null;
  creditAllowed: boolean;
  creditLimitPaise: number | null;
};

export function parseCustomerCreate(body: unknown): CustomerCreate {
  const r = objectOf(body, [
    'name',
    'phone',
    'customerType',
    'patientId',
    'staffUserId',
    'ipdRef',
    'creditAllowed',
    'creditLimitPaise',
  ]);
  const type = r.customerType;
  if (type !== 'WALK_IN' && type !== 'OPD_PATIENT' && type !== 'STAFF' && type !== 'IPD') {
    throw new BillingRuleError('customerType', 'TYPE_INVALID');
  }
  const name = text(r.name, 'name', 120);
  if (name === '') throw new BillingRuleError('name', 'NAME_REQUIRED');
  const out: CustomerCreate = {
    name,
    phone: 'phone' in r ? phoneOf(r.phone, 'phone') : null,
    customerType: type,
    patientId: null,
    staffUserId: null,
    ipdRef: null,
    creditAllowed: false,
    creditLimitPaise: null,
  };
  if (type === 'OPD_PATIENT') out.patientId = idOf(r.patientId, 'patientId');
  else if (r.patientId !== undefined && r.patientId !== null)
    throw new BillingRuleError('patientId', 'NOT_FOR_TYPE');
  if (type === 'STAFF') out.staffUserId = idOf(r.staffUserId, 'staffUserId');
  else if (r.staffUserId !== undefined && r.staffUserId !== null)
    throw new BillingRuleError('staffUserId', 'NOT_FOR_TYPE');
  if (type === 'IPD') {
    out.ipdRef = optionalText(r.ipdRef ?? null, 'ipdRef', 60);
    if (out.ipdRef === null) throw new BillingRuleError('ipdRef', 'IPD_REF_REQUIRED');
  } else if (r.ipdRef !== undefined && r.ipdRef !== null)
    throw new BillingRuleError('ipdRef', 'NOT_FOR_TYPE');
  if ('creditAllowed' in r) {
    if (typeof r.creditAllowed !== 'boolean')
      throw new BillingRuleError('creditAllowed', 'BOOLEAN_INVALID');
    out.creditAllowed = r.creditAllowed;
  }
  if ('creditLimitPaise' in r)
    out.creditLimitPaise =
      r.creditLimitPaise === null ? null : money(r.creditLimitPaise, 'creditLimitPaise');
  return out;
}

export type CustomerPatch = {
  name?: string;
  phone?: string | null;
  ipdRef?: string | null;
  creditAllowed?: boolean;
  creditLimitPaise?: number | null;
  active?: boolean;
};

export function parseCustomerPatch(body: unknown): CustomerPatch {
  const r = objectOf(body, [
    'name',
    'phone',
    'ipdRef',
    'creditAllowed',
    'creditLimitPaise',
    'active',
  ]);
  const out: CustomerPatch = {};
  if ('name' in r) {
    out.name = text(r.name, 'name', 120);
    if (out.name === '') throw new BillingRuleError('name', 'NAME_REQUIRED');
  }
  if ('phone' in r) out.phone = phoneOf(r.phone, 'phone');
  if ('ipdRef' in r) out.ipdRef = optionalText(r.ipdRef, 'ipdRef', 60);
  for (const k of ['creditAllowed', 'active'] as const) {
    if (k in r) {
      if (typeof r[k] !== 'boolean') throw new BillingRuleError(k, 'BOOLEAN_INVALID');
      out[k] = r[k] as boolean;
    }
  }
  if ('creditLimitPaise' in r)
    out.creditLimitPaise =
      r.creditLimitPaise === null ? null : money(r.creditLimitPaise, 'creditLimitPaise');
  if (Object.keys(out).length === 0) throw new BillingRuleError('body', 'NOTHING_TO_CHANGE');
  return out;
}

export type SettleInput = {
  customerId: string;
  payments: Array<{ paymentModeId: string; amountPaise: number; referenceNo: string | null }>;
  idempotencyKey: string | null;
};

export function parseSettle(body: unknown): SettleInput {
  const r = objectOf(body, ['customerId', 'payments', 'idempotencyKey']);
  if (
    !Array.isArray(r.payments) ||
    r.payments.length === 0 ||
    r.payments.length > SALE_LIMITS.maxPayments
  ) {
    throw new BillingRuleError('payments', 'PAYMENTS_INVALID');
  }
  const payments = r.payments.map((raw, i) => {
    const p = objectOf(raw, ['paymentModeId', 'amountPaise', 'referenceNo']);
    const amount = money(p.amountPaise, `payments.${i}.amountPaise`);
    if (amount < 1) throw new BillingRuleError(`payments.${i}.amountPaise`, 'MONEY_INVALID');
    return {
      paymentModeId: idOf(p.paymentModeId, `payments.${i}.paymentModeId`),
      amountPaise: amount,
      referenceNo:
        'referenceNo' in p ? optionalText(p.referenceNo, `payments.${i}.referenceNo`, 60) : null,
    };
  });
  if (new Set(payments.map((p) => p.paymentModeId)).size !== payments.length) {
    throw new BillingRuleError('payments', 'PAYMENT_MODE_DUPLICATE');
  }
  const key = r.idempotencyKey === undefined || r.idempotencyKey === null ? null : r.idempotencyKey;
  if (key !== null && typeof key !== 'string')
    throw new BillingRuleError('idempotencyKey', 'KEY_INVALID');
  return { customerId: idOf(r.customerId, 'customerId'), payments, idempotencyKey: key };
}
