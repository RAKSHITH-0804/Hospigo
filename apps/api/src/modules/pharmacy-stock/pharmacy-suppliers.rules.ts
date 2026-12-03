import { PHARMACY_SUPPLIERS_CONFIG as C } from './pharmacy-suppliers.config';
import { MedicineRuleError } from './pharmacy-medicines.rules';

/** Same refusal type as the medicines (field and a plain reason); the service turns it into a 400. */
export const SupplierRuleError = MedicineRuleError;

export type SupplierFields = {
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  drugLicenceNo: string | null;
  active: boolean;
};
export type SupplierCreate = SupplierFields & { code: string };
/** Only the fields that were sent. `code` is kept only to refuse a change of it. */
export type SupplierPatch = Partial<SupplierFields> & { code?: string };

const KNOWN = new Set([
  'code',
  'name',
  'contactPerson',
  'phone',
  'email',
  'address',
  'gstin',
  'drugLicenceNo',
  'active',
]);

function objectOf(body: unknown): Record<string, unknown> {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new SupplierRuleError('body', 'BODY_INVALID');
  }
  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!KNOWN.has(key)) throw new SupplierRuleError(key, 'FIELD_UNKNOWN');
  }
  return record;
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') throw new SupplierRuleError(field, 'TEXT_INVALID');
  const t = value.trim();
  if (t.length > max) throw new SupplierRuleError(field, 'TOO_LONG');
  return t;
}

/** Optional text: null or a blank string means "none". */
function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === null) return null;
  const t = text(value, field, max);
  return t === '' ? null : t;
}

function readFields(r: Record<string, unknown>): Partial<SupplierFields> {
  const out: Partial<SupplierFields> = {};
  if ('name' in r) {
    const name = text(r.name, 'name', C.nameMax);
    if (name === '') throw new SupplierRuleError('name', 'NAME_REQUIRED');
    out.name = name;
  }
  if ('contactPerson' in r) {
    out.contactPerson = optionalText(r.contactPerson, 'contactPerson', C.contactPersonMax);
  }
  if ('phone' in r) {
    out.phone = optionalText(r.phone, 'phone', C.phoneMax);
    if (out.phone !== null && !C.phonePattern.test(out.phone)) {
      throw new SupplierRuleError('phone', 'PHONE_INVALID');
    }
  }
  if ('email' in r) {
    out.email = optionalText(r.email, 'email', C.emailMax);
    if (out.email !== null && !C.emailPattern.test(out.email)) {
      throw new SupplierRuleError('email', 'EMAIL_INVALID');
    }
  }
  if ('address' in r) out.address = optionalText(r.address, 'address', C.addressMax);
  // GSTIN and the drug licence number are free text for now: no format check.
  if ('gstin' in r) out.gstin = optionalText(r.gstin, 'gstin', C.gstinMax);
  if ('drugLicenceNo' in r) {
    out.drugLicenceNo = optionalText(r.drugLicenceNo, 'drugLicenceNo', C.drugLicenceMax);
  }
  if ('active' in r) {
    if (typeof r.active !== 'boolean') throw new SupplierRuleError('active', 'ACTIVE_INVALID');
    out.active = r.active;
  }
  return out;
}

export function parseSupplierCreate(body: unknown): SupplierCreate {
  const r = objectOf(body);
  if (!('code' in r) || typeof r.code !== 'string') {
    throw new SupplierRuleError('code', 'CODE_REQUIRED');
  }
  const code = r.code.trim();
  if (code === '') throw new SupplierRuleError('code', 'CODE_REQUIRED');
  if (code.length > C.codeMax || !C.codePattern.test(code)) {
    throw new SupplierRuleError('code', 'CODE_INVALID');
  }
  if (!('name' in r)) throw new SupplierRuleError('name', 'NAME_REQUIRED');
  const f = readFields(r);
  return {
    code,
    name: f.name as string,
    contactPerson: f.contactPerson ?? null,
    phone: f.phone ?? null,
    email: f.email ?? null,
    address: f.address ?? null,
    gstin: f.gstin ?? null,
    drugLicenceNo: f.drugLicenceNo ?? null,
    active: f.active ?? true,
  };
}

export function parseSupplierPatch(body: unknown): SupplierPatch {
  const r = objectOf(body);
  const patch: SupplierPatch = readFields(r);
  if ('code' in r) {
    if (typeof r.code !== 'string') throw new SupplierRuleError('code', 'CODE_INVALID');
    patch.code = r.code.trim();
  }
  if (Object.keys(patch).length === 0) throw new SupplierRuleError('body', 'NOTHING_TO_CHANGE');
  return patch;
}
