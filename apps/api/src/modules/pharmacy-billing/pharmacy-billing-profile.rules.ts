import { MedicineRuleError } from '../pharmacy-stock/pharmacy-medicines.rules';
import { isValidPoFormat } from '../pharmacy-stock/pharmacy-po-number';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';

/** Same refusal type as the other Pharmacy rules (field and a plain reason); the service turns it into a 400. */
export const BillingRuleError = MedicineRuleError;

export function objectOf(body: unknown, known: readonly string[]): Record<string, unknown> {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new BillingRuleError('body', 'BODY_INVALID');
  }
  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!known.includes(key)) throw new BillingRuleError(key, 'FIELD_UNKNOWN');
  }
  return record;
}

export function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') throw new BillingRuleError(field, 'TEXT_INVALID');
  const t = value.trim();
  if (t.length > max) throw new BillingRuleError(field, 'TOO_LONG');
  return t;
}

export function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === null) return null;
  const t = text(value, field, max);
  return t === '' ? null : t;
}

export function optionalDate(value: unknown, field: string): string | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BillingRuleError(field, 'DATE_INVALID');
  }
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new BillingRuleError(field, 'DATE_INVALID');
  }
  return value;
}

const PROFILE_TEXT: Array<[string, number]> = [
  ['addressLine2', C.addressMax],
  ['city', C.cityMax],
  ['state', C.cityMax],
  ['pincode', 10],
  ['phone', C.phoneMax],
  ['email', C.emailMax],
  ['gstin', C.gstinMax],
  ['footerText', C.footerMax],
];
const FORMAT_FIELDS = [
  'billNumberFormat',
  'creditNoteNumberFormat',
  'receiptNumberFormat',
] as const;
const PROFILE_KNOWN = [
  'branchId',
  'legalName',
  'addressLine1',
  'active',
  ...PROFILE_TEXT.map(([k]) => k),
  ...FORMAT_FIELDS,
] as const;

export type ProfileFields = {
  legalName: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  footerText: string | null;
  billNumberFormat?: string;
  creditNoteNumberFormat?: string;
  receiptNumberFormat?: string;
  active?: boolean;
};

/** The whole profile is sent (a replace), with the branch it belongs to (null = the hospital default). */
export function parseProfile(body: unknown): { branchId: string | null; fields: ProfileFields } {
  const r = objectOf(body, PROFILE_KNOWN);
  let branchId: string | null = null;
  if (r.branchId !== undefined && r.branchId !== null) {
    if (typeof r.branchId !== 'string' || !C.idPattern.test(r.branchId)) {
      throw new BillingRuleError('branchId', 'ID_INVALID');
    }
    branchId = r.branchId;
  }
  const legalName = text(r.legalName, 'legalName', C.nameMax);
  if (legalName === '') throw new BillingRuleError('legalName', 'NAME_REQUIRED');
  const addressLine1 = text(r.addressLine1, 'addressLine1', C.addressMax);
  if (addressLine1 === '') throw new BillingRuleError('addressLine1', 'ADDRESS_REQUIRED');
  const fields: Record<string, unknown> = { legalName, addressLine1 };
  for (const [key, max] of PROFILE_TEXT) {
    fields[key] = key in r ? optionalText(r[key], key, max) : null;
  }
  for (const key of FORMAT_FIELDS) {
    if (key in r) {
      if (!isValidPoFormat(r[key])) throw new BillingRuleError(key, 'FORMAT_INVALID');
      fields[key] = r[key];
    }
  }
  if ('active' in r) {
    if (typeof r.active !== 'boolean') throw new BillingRuleError('active', 'BOOLEAN_INVALID');
    fields.active = r.active;
  }
  return { branchId, fields: fields as ProfileFields };
}

export type LicenceFields = {
  label: string;
  number: string;
  validFrom: string | null;
  validTo: string | null;
  active: boolean;
};

export function parseLicence(body: unknown, partial: boolean): Partial<LicenceFields> {
  const r = objectOf(body, ['label', 'number', 'validFrom', 'validTo', 'active']);
  const out: Partial<LicenceFields> = {};
  if (!partial || 'label' in r) {
    const label = text(r.label, 'label', C.licenceLabelMax);
    if (label === '') throw new BillingRuleError('label', 'LABEL_REQUIRED');
    out.label = label;
  }
  if (!partial || 'number' in r) {
    const number = text(r.number, 'number', C.licenceNumberMax);
    if (number === '') throw new BillingRuleError('number', 'NUMBER_REQUIRED');
    out.number = number;
  }
  if ('validFrom' in r) out.validFrom = optionalDate(r.validFrom, 'validFrom');
  if ('validTo' in r) out.validTo = optionalDate(r.validTo, 'validTo');
  if (out.validFrom && out.validTo && out.validTo < out.validFrom) {
    throw new BillingRuleError('validTo', 'DATES_ORDER');
  }
  if ('active' in r) {
    if (typeof r.active !== 'boolean') throw new BillingRuleError('active', 'BOOLEAN_INVALID');
    out.active = r.active;
  }
  if (!partial) out.active ??= true;
  return out;
}

export type BillingSettingsPatch = {
  roundingMode?: (typeof C.roundingModes)[number];
  gstOnDiscountedPrice?: boolean;
  printPaperDefault?: (typeof C.papers)[number];
  textCharsPerLine?: number;
  defaultExpiryStopMonths?: number;
  creditLimitDefaultPaise?: number | null;
  allowOfferStacking?: boolean;
  returnMaxDays?: number | null;
  returnNeedsApproval?: boolean;
  requireOpenShift?: boolean;
};

export function parseBillingSettings(body: unknown): BillingSettingsPatch {
  const r = objectOf(body, [
    'roundingMode',
    'gstOnDiscountedPrice',
    'printPaperDefault',
    'textCharsPerLine',
    'defaultExpiryStopMonths',
    'creditLimitDefaultPaise',
    'allowOfferStacking',
    'returnMaxDays',
    'returnNeedsApproval',
    'requireOpenShift',
  ]);
  const out: BillingSettingsPatch = {};
  if ('roundingMode' in r) {
    if (!(C.roundingModes as readonly unknown[]).includes(r.roundingMode)) {
      throw new BillingRuleError('roundingMode', 'ROUNDING_INVALID');
    }
    out.roundingMode = r.roundingMode as BillingSettingsPatch['roundingMode'];
  }
  if ('gstOnDiscountedPrice' in r) {
    if (typeof r.gstOnDiscountedPrice !== 'boolean') {
      throw new BillingRuleError('gstOnDiscountedPrice', 'BOOLEAN_INVALID');
    }
    out.gstOnDiscountedPrice = r.gstOnDiscountedPrice;
  }
  if ('printPaperDefault' in r) {
    if (!(C.papers as readonly unknown[]).includes(r.printPaperDefault)) {
      throw new BillingRuleError('printPaperDefault', 'PAPER_INVALID');
    }
    out.printPaperDefault = r.printPaperDefault as BillingSettingsPatch['printPaperDefault'];
  }
  if ('textCharsPerLine' in r) {
    const n = r.textCharsPerLine;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < C.charsMin || n > C.charsMax) {
      throw new BillingRuleError('textCharsPerLine', 'CHARS_INVALID');
    }
    out.textCharsPerLine = n;
  }
  if ('defaultExpiryStopMonths' in r) {
    const n = r.defaultExpiryStopMonths;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 60) {
      throw new BillingRuleError('defaultExpiryStopMonths', 'MONTHS_INVALID');
    }
    out.defaultExpiryStopMonths = n;
  }
  if ('requireOpenShift' in r) {
    if (typeof r.requireOpenShift !== 'boolean') {
      throw new BillingRuleError('requireOpenShift', 'BOOLEAN_INVALID');
    }
    out.requireOpenShift = r.requireOpenShift;
  }
  if ('returnNeedsApproval' in r) {
    if (typeof r.returnNeedsApproval !== 'boolean') {
      throw new BillingRuleError('returnNeedsApproval', 'BOOLEAN_INVALID');
    }
    out.returnNeedsApproval = r.returnNeedsApproval;
  }
  if ('returnMaxDays' in r) {
    const n = r.returnMaxDays;
    if (n !== null && (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 3650)) {
      throw new BillingRuleError('returnMaxDays', 'DAYS_INVALID');
    }
    out.returnMaxDays = n;
  }
  if ('allowOfferStacking' in r) {
    if (typeof r.allowOfferStacking !== 'boolean') {
      throw new BillingRuleError('allowOfferStacking', 'BOOLEAN_INVALID');
    }
    out.allowOfferStacking = r.allowOfferStacking;
  }
  if ('creditLimitDefaultPaise' in r) {
    const n = r.creditLimitDefaultPaise;
    if (
      n !== null &&
      (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 100_000_000_000)
    ) {
      throw new BillingRuleError('creditLimitDefaultPaise', 'MONEY_INVALID');
    }
    out.creditLimitDefaultPaise = n;
  }
  if (Object.keys(out).length === 0) throw new BillingRuleError('body', 'NOTHING_TO_CHANGE');
  return out;
}
