import {
  PHARMACY_MEDICINES_CONFIG as C,
  isMedicineSchedule,
  isMedicineUnit,
  isPackUnit,
} from './pharmacy-medicines.config';
import type { MedicineScheduleCode } from './pharmacy-medicines.config';

/** A refusal of one field, in plain codes. The service turns it into a 400. */
export class MedicineRuleError extends Error {
  constructor(
    readonly field: string,
    readonly reason: string,
  ) {
    super(`${field}: ${reason}`);
  }
}

export type MedicineFields = {
  name: string;
  composition: string | null;
  form: string | null;
  strength: string | null;
  unit: string | null;
  unitsPerPack: number;
  packsPerBox: number | null;
  packUnit: string | null;
  canBeSoldLoose: boolean;
  manufacturer: string | null;
  schedule: MedicineScheduleCode;
  hsnCode: string | null;
  reorderLevel: number;
  /** basis points; null = not set (sales refused), 0 = a real 0% */
  gstRateBp: number | null;
  /** null = the hospital default */
  expiryStopMonths: number | null;
  active: boolean;
};
export type MedicineCreate = MedicineFields & { code: string };
/** Only the fields that were sent. `code` is kept only to refuse a change of it. */
export type MedicinePatch = Partial<MedicineFields> & { code?: string };

const KNOWN = new Set([
  'code',
  'name',
  'composition',
  'form',
  'strength',
  'unit',
  'unitsPerPack',
  'packsPerBox',
  'packUnit',
  'canBeSoldLoose',
  'manufacturer',
  'schedule',
  'hsnCode',
  'reorderLevel',
  'gstRateBp',
  'expiryStopMonths',
  'active',
]);

function objectOf(body: unknown): Record<string, unknown> {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new MedicineRuleError('body', 'BODY_INVALID');
  }
  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!KNOWN.has(key)) {
      throw new MedicineRuleError(key, 'FIELD_UNKNOWN');
    }
  }
  return record;
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') {
    throw new MedicineRuleError(field, 'TEXT_INVALID');
  }
  const t = value.trim();
  if (t.length > max) {
    throw new MedicineRuleError(field, 'TOO_LONG');
  }
  return t;
}

/** Optional text: null or a blank string means "none". */
function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === null) {
    return null;
  }
  const t = text(value, field, max);
  return t === '' ? null : t;
}

function wholeNumber(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new MedicineRuleError(field, 'NUMBER_INVALID');
  }
  if (value < min || value > max) {
    throw new MedicineRuleError(field, 'OUT_OF_RANGE');
  }
  return value;
}

/** Reads the fields that are present (shared by create and update). */
function readFields(r: Record<string, unknown>): Partial<MedicineFields> {
  const out: Partial<MedicineFields> = {};
  if ('name' in r) {
    const name = text(r.name, 'name', C.nameMax);
    if (name === '') throw new MedicineRuleError('name', 'NAME_REQUIRED');
    out.name = name;
  }
  if ('composition' in r)
    out.composition = optionalText(r.composition, 'composition', C.compositionMax);
  if ('form' in r) out.form = optionalText(r.form, 'form', C.formMax);
  if ('strength' in r) out.strength = optionalText(r.strength, 'strength', C.strengthMax);
  if ('manufacturer' in r) {
    out.manufacturer = optionalText(r.manufacturer, 'manufacturer', C.manufacturerMax);
  }
  if ('hsnCode' in r) out.hsnCode = optionalText(r.hsnCode, 'hsnCode', C.hsnMax);
  if ('unit' in r) {
    if (r.unit === null) {
      out.unit = null;
    } else if (typeof r.unit === 'string' && isMedicineUnit(r.unit)) {
      out.unit = r.unit;
    } else {
      throw new MedicineRuleError('unit', 'UNIT_INVALID');
    }
  }
  if ('schedule' in r) {
    if (typeof r.schedule !== 'string' || !isMedicineSchedule(r.schedule)) {
      throw new MedicineRuleError('schedule', 'SCHEDULE_INVALID');
    }
    out.schedule = r.schedule;
  }
  if ('packsPerBox' in r) {
    out.packsPerBox =
      r.packsPerBox === null
        ? null
        : wholeNumber(r.packsPerBox, 'packsPerBox', 1, C.packsPerBoxMax);
  }
  if ('packUnit' in r) {
    if (r.packUnit === null) {
      out.packUnit = null;
    } else if (typeof r.packUnit === 'string' && isPackUnit(r.packUnit)) {
      out.packUnit = r.packUnit;
    } else {
      throw new MedicineRuleError('packUnit', 'PACK_UNIT_INVALID');
    }
  }
  if ('canBeSoldLoose' in r) {
    if (typeof r.canBeSoldLoose !== 'boolean') {
      throw new MedicineRuleError('canBeSoldLoose', 'LOOSE_INVALID');
    }
    out.canBeSoldLoose = r.canBeSoldLoose;
  }
  if ('unitsPerPack' in r)
    out.unitsPerPack = wholeNumber(r.unitsPerPack, 'unitsPerPack', 1, C.unitsPerPackMax);
  if ('reorderLevel' in r) {
    out.reorderLevel = wholeNumber(r.reorderLevel, 'reorderLevel', 0, C.reorderLevelMax);
  }
  if ('gstRateBp' in r) {
    out.gstRateBp =
      r.gstRateBp === null ? null : wholeNumber(r.gstRateBp, 'gstRateBp', 0, C.gstRateBpMax);
  }
  if ('expiryStopMonths' in r) {
    out.expiryStopMonths =
      r.expiryStopMonths === null
        ? null
        : wholeNumber(r.expiryStopMonths, 'expiryStopMonths', 0, C.expiryStopMonthsMax);
  }
  if ('active' in r) {
    if (typeof r.active !== 'boolean') throw new MedicineRuleError('active', 'ACTIVE_INVALID');
    out.active = r.active;
  }
  return out;
}

export function parseMedicineCreate(body: unknown): MedicineCreate {
  const r = objectOf(body);
  if (!('code' in r) || typeof r.code !== 'string') {
    throw new MedicineRuleError('code', 'CODE_REQUIRED');
  }
  const code = r.code.trim();
  if (code === '') throw new MedicineRuleError('code', 'CODE_REQUIRED');
  if (code.length > C.codeMax || !C.codePattern.test(code)) {
    throw new MedicineRuleError('code', 'CODE_INVALID');
  }
  if (!('name' in r)) throw new MedicineRuleError('name', 'NAME_REQUIRED');
  const f = readFields(r);
  if (f.canBeSoldLoose === true && (f.unitsPerPack ?? 1) <= 1) {
    throw new MedicineRuleError('canBeSoldLoose', 'LOOSE_NEEDS_MANY_UNITS');
  }
  return {
    code,
    name: f.name as string,
    composition: f.composition ?? null,
    form: f.form ?? null,
    strength: f.strength ?? null,
    unit: f.unit ?? null,
    unitsPerPack: f.unitsPerPack ?? 1,
    packsPerBox: f.packsPerBox ?? null,
    packUnit: f.packUnit ?? null,
    // not given: a pack of several units may be broken, a single-unit pack may not
    canBeSoldLoose: f.canBeSoldLoose ?? (f.unitsPerPack ?? 1) > 1,
    manufacturer: f.manufacturer ?? null,
    schedule: f.schedule ?? 'NONE',
    hsnCode: f.hsnCode ?? null,
    reorderLevel: f.reorderLevel ?? 0,
    gstRateBp: f.gstRateBp ?? null,
    expiryStopMonths: f.expiryStopMonths ?? null,
    active: f.active ?? true,
  };
}

export function parseMedicinePatch(body: unknown): MedicinePatch {
  const r = objectOf(body);
  const patch: MedicinePatch = readFields(r);
  if ('code' in r) {
    if (typeof r.code !== 'string') throw new MedicineRuleError('code', 'CODE_INVALID');
    patch.code = r.code.trim();
  }
  if (Object.keys(patch).length === 0) {
    throw new MedicineRuleError('body', 'NOTHING_TO_CHANGE');
  }
  return patch;
}

export function parseBranchToggle(body: unknown): { enabled: boolean } {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new MedicineRuleError('body', 'BODY_INVALID');
  }
  const r = body as Record<string, unknown>;
  const extra = Object.keys(r).filter((k) => k !== 'enabled');
  if (extra.length > 0) throw new MedicineRuleError(extra[0]!, 'FIELD_UNKNOWN');
  if (typeof r.enabled !== 'boolean') throw new MedicineRuleError('enabled', 'ENABLED_INVALID');
  return { enabled: r.enabled };
}
