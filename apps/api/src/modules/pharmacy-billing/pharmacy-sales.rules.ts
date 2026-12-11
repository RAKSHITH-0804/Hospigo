import { BillingRuleError, objectOf, optionalText, text } from './pharmacy-billing-profile.rules';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';
import type { UnitLevel } from './pharmacy-sale-pricing';

export const SALE_LIMITS = {
  maxLines: 60,
  maxQuantity: 100_000,
  maxPayments: 6,
  maxMoneyPaise: 100_000_000, // one million rupees on one line or payment is a typing mistake
  reasonMax: 200,
  searchMax: 60,
} as const;

export type SaleLineInput = {
  medicineId: string;
  unit: UnitLevel;
  quantity: number;
  batchId?: string;
  /** a new price per entered unit (a price change: needs a reason) */
  unitPricePaise?: number;
  priceChangeReason?: string;
  prescriptionItemId?: string;
  /** an ad-hoc discount on this line in paise (needs the discount right and a reason) */
  discountPaise?: number;
  discountReason?: string;
};

export type RegisterInput = {
  lineIndex: number;
  patientName?: string;
  patientAge?: number | null;
  patientAddress?: string;
  patientPhone?: string | null;
  prescriberName?: string;
  prescriberRegNo?: string;
  rxDate?: string;
};

export type PaymentInput = {
  paymentModeId: string;
  amountPaise: number;
  referenceNo: string | null;
};

export type SaleInput = {
  kind: 'SALE' | 'DEPARTMENT_SUPPLY';
  departmentName: string | null;
  customer: { id?: string; name?: string; phone?: string } | null;
  prescriptionId: string | null;
  doctorName: string | null;
  lines: SaleLineInput[];
  register: RegisterInput[];
  payments: PaymentInput[];
  /** a coupon code of an offer */
  couponCode: string | null;
  /** an ad-hoc discount on the whole bill, spread over the lines (needs the discount right and a reason) */
  billDiscount: { amountPaise: number; reason: string } | null;
  idempotencyKey: string | null;
};

const idOf = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !C.idPattern.test(v))
    throw new BillingRuleError(field, 'ID_INVALID');
  return v;
};
const whole = (v: unknown, field: string, min: number, max: number): number => {
  if (typeof v !== 'number' || !Number.isInteger(v))
    throw new BillingRuleError(field, 'NUMBER_INVALID');
  if (v < min || v > max) throw new BillingRuleError(field, 'OUT_OF_RANGE');
  return v;
};
const array = (v: unknown, field: string, max: number): unknown[] => {
  if (!Array.isArray(v)) throw new BillingRuleError(field, 'LIST_INVALID');
  if (v.length > max) throw new BillingRuleError(field, 'TOO_MANY');
  return v;
};

function parseLine(raw: unknown, i: number): SaleLineInput {
  const f = `lines.${i}`;
  const r = objectOf(raw, [
    'medicineId',
    'unit',
    'quantity',
    'batchId',
    'unitPricePaise',
    'priceChangeReason',
    'prescriptionItemId',
    'discountPaise',
    'discountReason',
  ]);
  if (r.unit !== 'LOOSE' && r.unit !== 'STRIP' && r.unit !== 'BOX') {
    throw new BillingRuleError(`${f}.unit`, 'UNIT_INVALID');
  }
  const line: SaleLineInput = {
    medicineId: idOf(r.medicineId, `${f}.medicineId`),
    unit: r.unit,
    quantity: whole(r.quantity, `${f}.quantity`, 1, SALE_LIMITS.maxQuantity),
  };
  if (r.batchId !== undefined && r.batchId !== null) line.batchId = idOf(r.batchId, `${f}.batchId`);
  if (r.prescriptionItemId !== undefined && r.prescriptionItemId !== null) {
    line.prescriptionItemId = idOf(r.prescriptionItemId, `${f}.prescriptionItemId`);
  }
  if (r.unitPricePaise !== undefined && r.unitPricePaise !== null) {
    line.unitPricePaise = whole(
      r.unitPricePaise,
      `${f}.unitPricePaise`,
      0,
      SALE_LIMITS.maxMoneyPaise,
    );
    if (r.priceChangeReason !== undefined && r.priceChangeReason !== null) {
      const reason = text(r.priceChangeReason, `${f}.priceChangeReason`, SALE_LIMITS.reasonMax);
      if (reason !== '') line.priceChangeReason = reason;
    }
  } else if (r.priceChangeReason !== undefined && r.priceChangeReason !== null) {
    throw new BillingRuleError(`${f}.priceChangeReason`, 'REASON_WITHOUT_PRICE');
  }
  if (r.discountPaise !== undefined && r.discountPaise !== null) {
    line.discountPaise = whole(r.discountPaise, `${f}.discountPaise`, 1, SALE_LIMITS.maxMoneyPaise);
    const reason = text(r.discountReason ?? '', `${f}.discountReason`, SALE_LIMITS.reasonMax);
    if (reason === '') throw new BillingRuleError(`${f}.discountReason`, 'REASON_REQUIRED');
    line.discountReason = reason;
  } else if (r.discountReason !== undefined && r.discountReason !== null) {
    throw new BillingRuleError(`${f}.discountReason`, 'REASON_WITHOUT_DISCOUNT');
  }
  return line;
}

function parseRegister(raw: unknown, i: number): RegisterInput {
  const f = `register.${i}`;
  const r = objectOf(raw, [
    'lineIndex',
    'patientName',
    'patientAge',
    'patientAddress',
    'patientPhone',
    'prescriberName',
    'prescriberRegNo',
    'rxDate',
  ]);
  const out: RegisterInput = {
    lineIndex: whole(r.lineIndex, `${f}.lineIndex`, 0, SALE_LIMITS.maxLines - 1),
  };
  if ('patientName' in r) out.patientName = text(r.patientName, `${f}.patientName`, 120);
  if ('patientAddress' in r)
    out.patientAddress = text(r.patientAddress, `${f}.patientAddress`, 250);
  if ('prescriberName' in r)
    out.prescriberName = text(r.prescriberName, `${f}.prescriberName`, 120);
  if ('prescriberRegNo' in r)
    out.prescriberRegNo = text(r.prescriberRegNo, `${f}.prescriberRegNo`, 60);
  if ('patientPhone' in r) out.patientPhone = optionalText(r.patientPhone, `${f}.patientPhone`, 20);
  if ('patientAge' in r) {
    out.patientAge = r.patientAge === null ? null : whole(r.patientAge, `${f}.patientAge`, 0, 130);
  }
  if ('rxDate' in r) {
    if (typeof r.rxDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.rxDate)) {
      throw new BillingRuleError(`${f}.rxDate`, 'DATE_INVALID');
    }
    out.rxDate = r.rxDate;
  }
  return out;
}

function parsePayment(raw: unknown, i: number): PaymentInput {
  const f = `payments.${i}`;
  const r = objectOf(raw, ['paymentModeId', 'amountPaise', 'referenceNo']);
  return {
    paymentModeId: idOf(r.paymentModeId, `${f}.paymentModeId`),
    amountPaise: whole(r.amountPaise, `${f}.amountPaise`, 1, SALE_LIMITS.maxMoneyPaise * 10),
    referenceNo: 'referenceNo' in r ? optionalText(r.referenceNo, `${f}.referenceNo`, 60) : null,
  };
}

function parseBillDiscount(raw: unknown): SaleInput['billDiscount'] {
  if (raw === undefined || raw === null) return null;
  const r = objectOf(raw, ['amountPaise', 'reason']);
  const reason = text(r.reason ?? '', 'billDiscount.reason', SALE_LIMITS.reasonMax);
  if (reason === '') throw new BillingRuleError('billDiscount.reason', 'REASON_REQUIRED');
  return {
    amountPaise: whole(r.amountPaise, 'billDiscount.amountPaise', 1, SALE_LIMITS.maxMoneyPaise),
    reason,
  };
}

const SALE_KNOWN = [
  'kind',
  'departmentName',
  'customer',
  'prescriptionId',
  'doctorName',
  'lines',
  'register',
  'payments',
  'couponCode',
  'billDiscount',
  'idempotencyKey',
] as const;

/** The body of a quote (payments optional) or a sale. Unknown fields are refused. */
export function parseSale(body: unknown, forQuote: boolean): SaleInput {
  const r = objectOf(body, SALE_KNOWN);
  const kind = r.kind === undefined ? 'SALE' : r.kind;
  if (kind !== 'SALE' && kind !== 'DEPARTMENT_SUPPLY')
    throw new BillingRuleError('kind', 'KIND_INVALID');
  let departmentName: string | null = null;
  if (kind === 'DEPARTMENT_SUPPLY') {
    departmentName = text(r.departmentName ?? '', 'departmentName', 80);
    if (departmentName === '') throw new BillingRuleError('departmentName', 'DEPARTMENT_REQUIRED');
  } else if (r.departmentName !== undefined && r.departmentName !== null) {
    throw new BillingRuleError('departmentName', 'DEPARTMENT_NOT_ALLOWED');
  }
  let customer: SaleInput['customer'] = null;
  if (r.customer !== undefined && r.customer !== null) {
    const c = objectOf(r.customer, ['id', 'name', 'phone']);
    customer = {};
    if (c.id !== undefined) customer.id = idOf(c.id, 'customer.id');
    if (c.name !== undefined) {
      const name = text(c.name, 'customer.name', 120);
      if (name !== '') customer.name = name;
    }
    if (c.phone !== undefined) {
      const phone = text(c.phone, 'customer.phone', 20);
      if (phone !== '') {
        if (!/^[0-9+() -]{5,20}$/.test(phone))
          throw new BillingRuleError('customer.phone', 'PHONE_INVALID');
        customer.phone = phone;
      }
    }
  }
  const lines = array(r.lines, 'lines', SALE_LIMITS.maxLines).map(parseLine);
  if (lines.length === 0) throw new BillingRuleError('lines', 'NO_LINES');
  const register =
    r.register === undefined
      ? []
      : array(r.register, 'register', SALE_LIMITS.maxLines).map(parseRegister);
  for (const entry of register) {
    if (entry.lineIndex >= lines.length)
      throw new BillingRuleError('register', 'LINE_INDEX_INVALID');
  }
  if (new Set(register.map((x) => x.lineIndex)).size !== register.length) {
    throw new BillingRuleError('register', 'LINE_INDEX_DUPLICATE');
  }
  const payments =
    r.payments === undefined
      ? []
      : array(r.payments, 'payments', SALE_LIMITS.maxPayments).map(parsePayment);
  if (!forQuote && r.payments === undefined)
    throw new BillingRuleError('payments', 'PAYMENTS_REQUIRED');
  if (new Set(payments.map((p) => p.paymentModeId)).size !== payments.length) {
    throw new BillingRuleError('payments', 'PAYMENT_MODE_DUPLICATE');
  }
  const key = r.idempotencyKey === undefined || r.idempotencyKey === null ? null : r.idempotencyKey;
  if (key !== null && typeof key !== 'string')
    throw new BillingRuleError('idempotencyKey', 'KEY_INVALID');
  return {
    kind,
    departmentName,
    customer,
    prescriptionId:
      r.prescriptionId === undefined || r.prescriptionId === null
        ? null
        : idOf(r.prescriptionId, 'prescriptionId'),
    doctorName: r.doctorName === undefined ? null : optionalText(r.doctorName, 'doctorName', 120),
    lines,
    register,
    payments,
    couponCode:
      r.couponCode === undefined || r.couponCode === null
        ? null
        : /^[A-Za-z0-9_-]{3,30}$/.test(String(r.couponCode))
          ? String(r.couponCode).toUpperCase()
          : (() => {
              throw new BillingRuleError('couponCode', 'COUPON_INVALID');
            })(),
    billDiscount: parseBillDiscount(r.billDiscount),
    idempotencyKey: key,
  };
}
