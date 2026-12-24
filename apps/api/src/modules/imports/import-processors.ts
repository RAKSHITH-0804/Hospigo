import type { TenantTx } from '../../database/tenant-db';
import { OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import { isRealDate } from '../opd-prices/local-date';
import { planPriceChange } from '../opd-prices/price-plan';
import type { PriceVisitType } from '../opd-prices/opd-prices.config';
import type { ChargeItemCategoryCode } from '../masters-admin/test-categories.config';
import { PHARMACY_SUPPLIERS_CONFIG as SUPPLIER_LIMITS } from '../pharmacy-stock/pharmacy-suppliers.config';
import {
  PHARMACY_MEDICINES_CONFIG as MEDICINE_LIMITS,
  isMedicineSchedule,
  isMedicineUnit,
  isPackUnit,
  type MedicineScheduleCode,
} from '../pharmacy-stock/pharmacy-medicines.config';
import { categoryProblem } from '../masters-admin/test-categories.rules';
import { EMAIL_PATTERN, PHONE_PATTERN } from '../staff/staff.rules';
import { STAFF_LIMITS } from '../staff/staff.config';
import { IMPORT_LIMITS, type ImportTypeCode } from './import.config';
import { STAFF_IMPORT_MAX_ROWS } from './staff-import.config';
import { loadStaffContext, type StaffData, type StaffRoleInfo } from './staff-import';
import type { ParsedSheet, RawCell } from './xlsx-file';

/** Step 8b, part C: what each Excel row means, checked against the hospital's data. */

const MAX_PAISE = 2_147_483_647;

export type RowIssue = { reason: string; field: string };
export type RowAction = 'CREATE' | 'UPDATE' | 'NONE';

export type TestData = {
  kind: 'TESTS';
  code: string;
  name: string;
  active: boolean;
  amountPaise: number | null;
  startDate: string | null;
  /** Phase 3: the category and modality the row ends with. Missing in batches read before Phase 3 = unchanged (LAB for a new test). */
  category?: ChargeItemCategoryCode;
  modality?: string | null;
  /** Radiology scan list only: what Radiology adds to the scan. Missing = leave as it is. */
  radiology?: { contrastPossible?: boolean; preparationNote?: string | null };
};
export type FeeData = {
  kind: 'DOCTOR_FEES';
  doctorCode: string;
  doctorProfileId: string;
  visitType: PriceVisitType;
  amountPaise: number;
  startDate: string | null;
  /** Step 9: the branch the fee is for (null = the doctor's hospital-wide fee). */
  branchId?: string | null;
  branchCode?: string;
};
export type MedicineData = {
  kind: 'MEDICINES';
  code: string;
  name: string;
  composition: string | null;
  form: string | null;
  active: boolean;
  /**
   * Pharmacy P1-1. A field that is MISSING here means "leave it as it is" (a blank cell, a column the file
   * does not have, or a batch read before P1-1); a new medicine then gets the default.
   */
  strength?: string;
  unit?: string;
  unitsPerPack?: number;
  manufacturer?: string;
  schedule?: MedicineScheduleCode;
  hsnCode?: string;
  reorderLevel?: number;
  /** Part 9: GST in basis points (a blank cell leaves it as it is; 0 is a real 0%) and the expiry stop window. */
  gstRateBp?: number;
  expiryStopMonths?: number;
  /** Pharmacy P1-1b: the box level, the pack name and the loose flag (missing = leave as it is). */
  packsPerBox?: number;
  packUnit?: string;
  canBeSoldLoose?: boolean;
};
export type SupplierData = {
  kind: 'SUPPLIERS';
  code: string;
  name: string;
  /** A field that is MISSING means "leave it as it is" (a blank cell); a new supplier gets none or active. */
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  gstin?: string;
  drugLicenceNo?: string;
  active?: boolean;
};
export type RowData = TestData | FeeData | MedicineData | SupplierData | StaffData;

export type PreparedRow = {
  rowNumber: number;
  matchKey: string;
  /** The source row as text/numbers (an audit copy; never read back by this logic). */
  raw: Record<string, string | number | boolean | null>;
  issue: RowIssue | null;
  action: RowAction | null;
  data: RowData | null;
};

type Latest = { amountPaise: number; effectiveFrom: Date };

export type ImportContext = {
  now: Date;
  timeZone: string;
  tests: Map<
    string,
    {
      id: string;
      kind: string;
      name: string;
      active: boolean;
      category: ChargeItemCategoryCode;
      modality: string | null;
      latest: Latest | null;
      /** Radiology scan list only. */
      contrastPossible?: boolean;
      preparationNote?: string | null;
    }
  >;
  /** Radiology scan list only: the kinds of scan Indigo switched on for the hospital. */
  radiologyModalities: Set<string>;
  doctors: Map<string, { id: string; active: boolean }>;
  /** Latest saved fee per doctor, visit type and scope: `doctorId|TYPE|branchId` (branch id empty = hospital-wide). */
  fees: Map<string, Latest>;
  /** Doctors who already have a saved new-visit fee in any scope. */
  newFeeDoctors: Set<string>;
  /** The hospital's branches by lower-case code. */
  branches: Map<string, { id: string }>;
  /** `doctorId|branchId` of every active branch link of the listed doctors. */
  doctorBranches: Set<string>;
  /** What the uploader may set: hospital-wide (and any branch), or only these branches. */
  feeScope: { wide: boolean; branches: ReadonlySet<string> };
  medicines: Map<
    string,
    {
      id: string;
      name: string;
      composition: string | null;
      form: string | null;
      active: boolean;
      strength: string | null;
      unit: string | null;
      unitsPerPack: number;
      manufacturer: string | null;
      schedule: MedicineScheduleCode;
      hsnCode: string | null;
      reorderLevel: number;
      gstRateBp: number | null;
      expiryStopMonths: number | null;
      packsPerBox: number | null;
      packUnit: string | null;
      canBeSoldLoose: boolean;
      /** the medicine has a stock batch: its pack structure can no longer change */
      hasStock: boolean;
    }
  >;
  /** Staff list only: the emails that exist, and the roles by code and by name. */
  staff: { emails: Set<string>; roles: Map<string, StaffRoleInfo> };
  suppliers: Map<
    string,
    {
      id: string;
      name: string;
      contactPerson: string | null;
      phone: string | null;
      email: string | null;
      address: string | null;
      gstin: string | null;
      drugLicenceNo: string | null;
      active: boolean;
    }
  >;
};

// ------------------------------------------------------------------------------ cell readers

function jsonSafe(value: RawCell): string | number | boolean | null {
  if (value === null) return null;
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? '[date]' : value.toISOString().slice(0, 10);
  if (typeof value === 'object') return 'formula' in value ? '[formula]' : '[error]';
  return value;
}

type Read<T> = { ok: true; value: T } | { ok: false; reason: string };

function textOf(cell: RawCell, max: number): Read<string> {
  if (cell === null) return { ok: true, value: '' };
  let text: string;
  if (typeof cell === 'string') text = cell.trim();
  else if (typeof cell === 'number' && Number.isFinite(cell)) text = String(cell);
  else return { ok: false, reason: 'TEXT_INVALID' };
  if (text.length > max || text.length > IMPORT_LIMITS.cellMax) {
    return { ok: false, reason: 'TOO_LONG' };
  }
  return { ok: true, value: text };
}

/** Rupees as typed (whole rupees, or up to two decimals) to whole paise; nothing else is accepted. */
function amountOf(cell: RawCell): Read<number | null> {
  if (cell === null) return { ok: true, value: null };
  let text: string;
  if (typeof cell === 'number') {
    if (!Number.isFinite(cell) || cell < 0) return { ok: false, reason: 'PRICE_INVALID' };
    text = String(cell);
  } else if (typeof cell === 'string') {
    text = cell.trim();
  } else {
    return { ok: false, reason: 'PRICE_INVALID' };
  }
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(text);
  if (!m) return { ok: false, reason: 'PRICE_INVALID' };
  const paise = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  if (paise > MAX_PAISE) return { ok: false, reason: 'PRICE_INVALID' };
  return { ok: true, value: paise };
}

function dateOf(cell: RawCell): Read<string | null> {
  if (cell === null) return { ok: true, value: null };
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return { ok: false, reason: 'DATE_INVALID' };
    return { ok: true, value: cell.toISOString().slice(0, 10) };
  }
  if (
    typeof cell === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(cell.trim()) &&
    isRealDate(cell.trim())
  ) {
    return { ok: true, value: cell.trim() };
  }
  // day first, as it is written in India: 25/12/2026 (a single-digit day or month is fine)
  const dayFirst =
    typeof cell === 'string' ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cell.trim()) : null;
  if (dayFirst) {
    const iso = `${dayFirst[3]}-${dayFirst[2]!.padStart(2, '0')}-${dayFirst[1]!.padStart(2, '0')}`;
    if (isRealDate(iso)) return { ok: true, value: iso };
  }
  return { ok: false, reason: 'DATE_INVALID' };
}

/** A cell with nothing in it (or only spaces): "not given". */
function isBlankCell(cell: RawCell | undefined): boolean {
  return cell === null || cell === undefined || (typeof cell === 'string' && cell.trim() === '');
}

function activeOf(cell: RawCell): Read<boolean> {
  if (cell === null) return { ok: true, value: true };
  if (typeof cell === 'boolean') return { ok: true, value: cell };
  if (typeof cell === 'number' && (cell === 0 || cell === 1))
    return { ok: true, value: cell === 1 };
  if (typeof cell === 'string') {
    const t = cell.trim().toLowerCase();
    if (['yes', 'y', 'true', '1', 'active'].includes(t)) return { ok: true, value: true };
    if (['no', 'n', 'false', '0', 'inactive'].includes(t)) return { ok: true, value: false };
  }
  return { ok: false, reason: 'ACTIVE_INVALID' };
}

/** A blank category cell means "not given": a new test is LAB, an existing test keeps its category. */
function categoryOf(cell: RawCell): Read<ChargeItemCategoryCode | null> {
  if (cell === null || (typeof cell === 'string' && cell.trim() === '')) {
    return { ok: true, value: null };
  }
  if (typeof cell === 'string') {
    const t = cell.trim().toLowerCase();
    if (t === 'lab' || t === 'laboratory') return { ok: true, value: 'LAB' };
    if (t === 'radiology') return { ok: true, value: 'RADIOLOGY' };
  }
  return { ok: false, reason: 'CATEGORY_INVALID' };
}

const MODALITY_WORDS: Record<string, string> = {
  xray: 'XRAY',
  usg: 'USG',
  ultrasound: 'USG',
  mammography: 'MAMMOGRAPHY',
  mammogram: 'MAMMOGRAPHY',
  dexa: 'DEXA',
  fluoroscopy: 'FLUOROSCOPY',
  ct: 'CT',
  ctscan: 'CT',
  mri: 'MRI',
  other: 'OTHER',
};

/** A blank modality cell means "not given". The words are matched on letters and digits only. */
function modalityOf(cell: RawCell): Read<string | null> {
  if (cell === null || (typeof cell === 'string' && cell.trim() === '')) {
    return { ok: true, value: null };
  }
  if (typeof cell === 'string') {
    const code =
      MODALITY_WORDS[
        cell
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
      ];
    if (code) return { ok: true, value: code };
  }
  return { ok: false, reason: 'MODALITY_INVALID' };
}

function visitTypeOf(cell: RawCell): Read<PriceVisitType> {
  if (typeof cell === 'string') {
    const t = cell
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    if (t === 'NEW' || t === 'FOLLOW_UP') return { ok: true, value: t };
  }
  return { ok: false, reason: 'VISIT_TYPE_INVALID' };
}

/** A whole number in a range; a blank cell is "not given" (null). Text like "10" is accepted, "10.5" is not. */
function wholeOf(cell: RawCell, min: number, max: number, reason: string): Read<number | null> {
  if (cell === null) return { ok: true, value: null };
  let n: number;
  if (typeof cell === 'number') n = cell;
  else if (typeof cell === 'string') {
    const t = cell.trim();
    if (t === '') return { ok: true, value: null };
    if (!/^\d{1,9}$/.test(t)) return { ok: false, reason };
    n = Number(t);
  } else return { ok: false, reason };
  if (!Number.isInteger(n) || n < min || n > max) return { ok: false, reason };
  return { ok: true, value: n };
}

/** A percentage with up to two decimals (12, 2.5, "5", "0") as basis points; blank = null; 0 is a real 0%. */
function percentOf(cell: RawCell, reason: string): Read<number | null> {
  if (cell === null) return { ok: true, value: null };
  let n: number;
  if (typeof cell === 'number') n = cell;
  else if (typeof cell === 'string') {
    const t = cell.trim().replace(/%$/, '').trim();
    if (t === '') return { ok: true, value: null };
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return { ok: false, reason };
    n = Number(t);
  } else return { ok: false, reason };
  const bp = Math.round(n * 100);
  if (
    !Number.isFinite(n) ||
    n < 0 ||
    Math.abs(bp - n * 100) > 1e-6 ||
    bp > MEDICINE_LIMITS.gstRateBpMax
  ) {
    return { ok: false, reason };
  }
  return { ok: true, value: bp };
}

function codeOf(cell: RawCell, max: number): Read<string> {
  const t = textOf(cell, max);
  if (!t.ok) return { ok: false, reason: 'CODE_INVALID' };
  if (t.value === '') return { ok: false, reason: 'CODE_REQUIRED' };
  if (!IMPORT_LIMITS.codePattern.test(t.value)) return { ok: false, reason: 'CODE_INVALID' };
  return { ok: true, value: t.value };
}

// -------------------------------------------------------------------------- row preparation

function firstCellProblem(cells: Record<string, RawCell>): RowIssue | null {
  for (const [field, value] of Object.entries(cells)) {
    if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
      return { reason: 'formula' in value ? 'FORMULA_NOT_ALLOWED' : 'CELL_ERROR', field };
    }
  }
  return null;
}

function prepareTest(row: ParsedSheet['rows'][number], ctx: ImportContext): PreparedRow {
  const c = row.cells;
  const raw = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, jsonSafe(v)]));
  const fail = (field: string, reason: string, key = ''): PreparedRow => ({
    rowNumber: row.rowNumber,
    matchKey: key || `row-${row.rowNumber}`,
    raw,
    issue: { reason, field },
    action: null,
    data: null,
  });
  const problem = firstCellProblem(c);
  if (problem) return fail(problem.field, problem.reason);
  const code = codeOf(c.code ?? null, IMPORT_LIMITS.codeMax);
  if (!code.ok) return fail('code', code.reason);
  const name = textOf(c.name ?? null, IMPORT_LIMITS.nameMax);
  if (!name.ok) return fail('name', name.reason, code.value);
  if (name.value === '') return fail('name', 'NAME_REQUIRED', code.value);
  const givenActive = activeOf(c.active ?? null);
  if (!givenActive.ok) return fail('active', givenActive.reason, code.value);
  // A blank Active cell leaves an existing test as it is (a new test is active): it never reactivates.
  const known = ctx.tests.get(code.value);
  const active = {
    ok: true as const,
    value: isBlankCell(c.active) && known ? known.active : givenActive.value,
  };
  const price = amountOf(c.price ?? null);
  if (!price.ok) return fail('price', price.reason, code.value);
  if (price.value === null && active.value) return fail('price', 'PRICE_REQUIRED', code.value);
  const start = dateOf(c.startDate ?? null);
  if (!start.ok) return fail('startDate', start.reason, code.value);
  const givenCategory = categoryOf(c.category ?? null);
  if (!givenCategory.ok) return fail('category', givenCategory.reason, code.value);
  const givenModality = modalityOf(c.modality ?? null);
  if (!givenModality.ok) return fail('modality', givenModality.reason, code.value);

  const item = ctx.tests.get(code.value);
  if (item && item.kind !== 'INVESTIGATION') {
    return fail('code', 'CODE_USED_BY_OTHER_ITEM', code.value);
  }
  // Category: what the file says; else what the test has; else LAB. Modality follows the category.
  const category: ChargeItemCategoryCode = givenCategory.value ?? item?.category ?? 'LAB';
  const modality =
    givenModality.value ?? (category === 'RADIOLOGY' ? (item?.modality ?? null) : null);
  const pairProblem = categoryProblem(category, modality);
  if (pairProblem) return fail(pairProblem.field, pairProblem.reason, code.value);
  let priceChanges = false;
  if (active.value && price.value !== null) {
    const plan = planPriceChange({
      requested: start.value ?? undefined,
      now: ctx.now,
      timeZone: ctx.timeZone,
      latest: item?.latest ?? null,
      amountPaise: price.value,
    });
    if (plan.kind === 'invalid') return fail('startDate', plan.reason, code.value);
    priceChanges = plan.kind === 'new';
  }
  const data: TestData = {
    kind: 'TESTS',
    code: code.value,
    name: name.value,
    active: active.value,
    amountPaise: active.value ? price.value : null,
    startDate: start.value,
    category,
    modality,
  };
  const action: RowAction = !item
    ? 'CREATE'
    : item.name !== name.value ||
        item.active !== active.value ||
        item.category !== category ||
        item.modality !== modality ||
        priceChanges
      ? 'UPDATE'
      : 'NONE';
  return { rowNumber: row.rowNumber, matchKey: code.value, raw, issue: null, action, data };
}

/**
 * A row of the Radiology scan list: the same checks and the same price history as a lab test row, but the category is
 * always RADIOLOGY, the kind of scan is required and must be one Indigo switched on for the hospital, and the
 * contrast and preparation note go to the scan's Radiology profile.
 */
function prepareRadiologyScan(row: ParsedSheet['rows'][number], ctx: ImportContext): PreparedRow {
  const base = prepareTest({ ...row, cells: { ...row.cells, category: 'Radiology' } }, ctx);
  if (base.issue !== null || base.data === null || base.data.kind !== 'TESTS') {
    return base;
  }
  const fail = (field: string, reason: string): PreparedRow => ({
    ...base,
    issue: { reason, field },
    action: null,
    data: null,
  });
  const data = base.data;
  if (!data.modality || !ctx.radiologyModalities.has(data.modality)) {
    return fail('modality', data.modality ? 'MODALITY_NOT_ENABLED' : 'MODALITY_REQUIRED');
  }
  const c = row.cells;
  const radiology: NonNullable<TestData['radiology']> = {};
  if (c.contrast !== undefined && c.contrast !== null) {
    const contrast = activeOf(c.contrast);
    if (!contrast.ok) return fail('contrast', 'CONTRAST_INVALID');
    radiology.contrastPossible = contrast.value;
  }
  if (c.preparationNote !== undefined && c.preparationNote !== null) {
    const note = textOf(c.preparationNote, 300);
    if (!note.ok) return fail('preparationNote', note.reason);
    radiology.preparationNote = note.value === '' ? null : note.value;
  }
  const item = ctx.tests.get(data.code);
  const profileChanges =
    (radiology.contrastPossible !== undefined &&
      radiology.contrastPossible !== (item?.contrastPossible ?? false)) ||
    (radiology.preparationNote !== undefined &&
      radiology.preparationNote !== (item?.preparationNote ?? null));
  return {
    ...base,
    action: base.action === 'NONE' && profileChanges ? 'UPDATE' : base.action,
    data: { ...data, radiology },
  };
}

function prepareFee(row: ParsedSheet['rows'][number], ctx: ImportContext): PreparedRow {
  const c = row.cells;
  const raw = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, jsonSafe(v)]));
  const fail = (field: string, reason: string, key = ''): PreparedRow => ({
    rowNumber: row.rowNumber,
    matchKey: key || `row-${row.rowNumber}`,
    raw,
    issue: { reason, field },
    action: null,
    data: null,
  });
  const problem = firstCellProblem(c);
  if (problem) return fail(problem.field, problem.reason);
  const doctorCode = textOf(c.doctorCode ?? null, IMPORT_LIMITS.codeMax);
  if (!doctorCode.ok || doctorCode.value === '') {
    return fail('doctorCode', doctorCode.ok ? 'DOCTOR_CODE_REQUIRED' : 'DOCTOR_NOT_FOUND');
  }
  const type = visitTypeOf(c.visitType ?? null);
  if (!type.ok) return fail('visitType', type.reason, doctorCode.value);
  const branchKey = textOf(c.branchCode ?? null, IMPORT_LIMITS.codeMax);
  const key = `${doctorCode.value}|${type.value}|${branchKey.ok ? branchKey.value.toLowerCase() : ''}`;
  const amount = amountOf(c.amount ?? null);
  if (!amount.ok) return fail('amount', amount.reason, key);
  if (amount.value === null) return fail('amount', 'PRICE_REQUIRED', key);
  const start = dateOf(c.startDate ?? null);
  if (!start.ok) return fail('startDate', start.reason, key);
  const doctor = ctx.doctors.get(doctorCode.value);
  if (!doctor) return fail('doctorCode', 'DOCTOR_NOT_FOUND', key);
  if (!doctor.active) return fail('doctorCode', 'DOCTOR_INACTIVE', key);
  // Step 9: blank branch code = the hospital-wide fee (hospital-wide Admin only); a code = that branch.
  const branchCell = textOf(c.branchCode ?? null, IMPORT_LIMITS.codeMax);
  if (!branchCell.ok) return fail('branchCode', branchCell.reason, key);
  const branchCode = branchCell.value;
  let branchId: string | null = null;
  if (branchCode === '') {
    if (!ctx.feeScope.wide) return fail('branchCode', 'BRANCH_SCOPE_FORBIDDEN', key);
  } else {
    const branch = ctx.branches.get(branchCode.toLowerCase());
    if (!branch) return fail('branchCode', 'BRANCH_NOT_FOUND', key);
    if (!ctx.feeScope.wide && !ctx.feeScope.branches.has(branch.id)) {
      return fail('branchCode', 'BRANCH_SCOPE_FORBIDDEN', key);
    }
    if (!ctx.doctorBranches.has(`${doctor.id}|${branch.id}`)) {
      return fail('branchCode', 'DOCTOR_NOT_IN_BRANCH', key);
    }
    branchId = branch.id;
  }
  const latest = ctx.fees.get(`${doctor.id}|${type.value}|${branchId ?? ''}`) ?? null;
  const plan = planPriceChange({
    requested: start.value ?? undefined,
    now: ctx.now,
    timeZone: ctx.timeZone,
    latest,
    amountPaise: amount.value,
  });
  if (plan.kind === 'invalid') return fail('startDate', plan.reason, key);
  const data: FeeData = {
    kind: 'DOCTOR_FEES',
    doctorCode: doctorCode.value,
    doctorProfileId: doctor.id,
    visitType: type.value,
    amountPaise: amount.value,
    startDate: start.value,
    branchId,
    branchCode,
  };
  const action: RowAction = plan.kind === 'unchanged' ? 'NONE' : latest ? 'UPDATE' : 'CREATE';
  return { rowNumber: row.rowNumber, matchKey: key, raw, issue: null, action, data };
}

function prepareMedicine(row: ParsedSheet['rows'][number], ctx: ImportContext): PreparedRow {
  const c = row.cells;
  const raw = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, jsonSafe(v)]));
  const fail = (field: string, reason: string, key = ''): PreparedRow => ({
    rowNumber: row.rowNumber,
    matchKey: key || `row-${row.rowNumber}`,
    raw,
    issue: { reason, field },
    action: null,
    data: null,
  });
  const problem = firstCellProblem(c);
  if (problem) return fail(problem.field, problem.reason);
  const code = codeOf(c.code ?? null, IMPORT_LIMITS.codeMax);
  if (!code.ok) return fail('code', code.reason);
  const name = textOf(c.name ?? null, IMPORT_LIMITS.nameMax);
  if (!name.ok) return fail('name', name.reason, code.value);
  if (name.value === '') return fail('name', 'NAME_REQUIRED', code.value);
  const composition = textOf(c.composition ?? null, IMPORT_LIMITS.compositionMax);
  if (!composition.ok) return fail('composition', composition.reason, code.value);
  const form = textOf(c.form ?? null, IMPORT_LIMITS.formMax);
  if (!form.ok) return fail('form', form.reason, code.value);
  const givenActive = activeOf(c.active ?? null);
  if (!givenActive.ok) return fail('active', givenActive.reason, code.value);
  // A blank Active cell leaves an existing medicine as it is (a new medicine is active): it never reactivates.
  const knownMedicine = ctx.medicines.get(code.value);
  const active = {
    ok: true as const,
    value: isBlankCell(c.active) && knownMedicine ? knownMedicine.active : givenActive.value,
  };
  // Pharmacy P1-1 columns: blank = not given = unchanged (a new medicine gets the default).
  const strength = textOf(c.strength ?? null, MEDICINE_LIMITS.strengthMax);
  if (!strength.ok) return fail('strength', strength.reason, code.value);
  const unit = textOf(c.unit ?? null, 40);
  if (!unit.ok) return fail('unit', unit.reason, code.value);
  const unitCode = unit.value.toUpperCase();
  if (unitCode !== '' && !isMedicineUnit(unitCode)) return fail('unit', 'UNIT_INVALID', code.value);
  const unitsPerPack = wholeOf(
    c.unitsPerPack ?? null,
    1,
    MEDICINE_LIMITS.unitsPerPackMax,
    'UNITS_PER_PACK_INVALID',
  );
  if (!unitsPerPack.ok) return fail('unitsPerPack', unitsPerPack.reason, code.value);
  const manufacturer = textOf(c.manufacturer ?? null, MEDICINE_LIMITS.manufacturerMax);
  if (!manufacturer.ok) return fail('manufacturer', manufacturer.reason, code.value);
  const schedule = textOf(c.schedule ?? null, 20);
  if (!schedule.ok) return fail('schedule', schedule.reason, code.value);
  const scheduleCode = schedule.value.toUpperCase();
  if (scheduleCode !== '' && !isMedicineSchedule(scheduleCode)) {
    return fail('schedule', 'SCHEDULE_INVALID', code.value);
  }
  const hsn = textOf(c.hsnCode ?? null, MEDICINE_LIMITS.hsnMax);
  if (!hsn.ok) return fail('hsnCode', hsn.reason, code.value);
  const reorder = wholeOf(
    c.reorderLevel ?? null,
    0,
    MEDICINE_LIMITS.reorderLevelMax,
    'REORDER_LEVEL_INVALID',
  );
  if (!reorder.ok) return fail('reorderLevel', reorder.reason, code.value);
  const gst = percentOf(c.gstRatePercent ?? null, 'GST_INVALID');
  if (!gst.ok) return fail('gstRatePercent', gst.reason, code.value);
  const stopMonths = wholeOf(
    c.expiryStopMonths ?? null,
    0,
    MEDICINE_LIMITS.expiryStopMonthsMax,
    'EXPIRY_STOP_INVALID',
  );
  if (!stopMonths.ok) return fail('expiryStopMonths', stopMonths.reason, code.value);
  const packsPerBox = wholeOf(
    c.packsPerBox ?? null,
    1,
    MEDICINE_LIMITS.packsPerBoxMax,
    'PACKS_PER_BOX_INVALID',
  );
  if (!packsPerBox.ok) return fail('packsPerBox', packsPerBox.reason, code.value);
  const packUnitText = textOf(c.packUnit ?? null, 40);
  if (!packUnitText.ok) return fail('packUnit', packUnitText.reason, code.value);
  const packUnitCode = packUnitText.value.toUpperCase();
  if (packUnitCode !== '' && !isPackUnit(packUnitCode)) {
    return fail('packUnit', 'PACK_UNIT_INVALID', code.value);
  }
  const looseGiven =
    c.canBeSoldLoose !== null &&
    c.canBeSoldLoose !== undefined &&
    String(c.canBeSoldLoose).trim() !== '';
  const loose = looseGiven ? activeOf(c.canBeSoldLoose ?? null) : null;
  if (loose && !loose.ok) return fail('canBeSoldLoose', 'LOOSE_INVALID', code.value);
  const existingRow = ctx.medicines.get(code.value);
  // the units per pack the row ends with (given, else what the medicine has, else 1 for a new one)
  const finalUnits = unitsPerPack.value ?? existingRow?.unitsPerPack ?? 1;
  if (loose && loose.ok && loose.value && finalUnits <= 1) {
    return fail('canBeSoldLoose', 'LOOSE_NEEDS_MANY_UNITS', code.value);
  }
  // not given: a new medicine is sold loose when its pack holds several units; an existing one keeps its
  // setting, except that a single-unit pack cannot be sold loose
  const looseValue: boolean | undefined =
    loose && loose.ok
      ? loose.value
      : !existingRow
        ? finalUnits > 1
        : finalUnits <= 1 && existingRow.canBeSoldLoose
          ? false
          : undefined;
  const data: MedicineData = {
    kind: 'MEDICINES',
    code: code.value,
    name: name.value,
    composition: composition.value || null,
    form: form.value || null,
    active: active.value,
    ...(strength.value !== '' ? { strength: strength.value } : {}),
    ...(unitCode !== '' ? { unit: unitCode } : {}),
    ...(unitsPerPack.value !== null ? { unitsPerPack: unitsPerPack.value } : {}),
    ...(manufacturer.value !== '' ? { manufacturer: manufacturer.value } : {}),
    ...(scheduleCode !== '' ? { schedule: scheduleCode as MedicineScheduleCode } : {}),
    ...(hsn.value !== '' ? { hsnCode: hsn.value } : {}),
    ...(reorder.value !== null ? { reorderLevel: reorder.value } : {}),
    ...(gst.value !== null ? { gstRateBp: gst.value } : {}),
    ...(stopMonths.value !== null ? { expiryStopMonths: stopMonths.value } : {}),
    ...(packsPerBox.value !== null ? { packsPerBox: packsPerBox.value } : {}),
    ...(packUnitCode !== '' ? { packUnit: packUnitCode } : {}),
    ...(looseValue !== undefined ? { canBeSoldLoose: looseValue } : {}),
  };
  const existing = ctx.medicines.get(code.value);
  // a medicine that has stock keeps its pack structure (a different pack is a new medicine)
  if (
    existing?.hasStock &&
    ((data.unit !== undefined && data.unit !== existing.unit) ||
      (data.unitsPerPack !== undefined && data.unitsPerPack !== existing.unitsPerPack) ||
      (data.packsPerBox !== undefined && data.packsPerBox !== existing.packsPerBox))
  ) {
    return fail(
      data.unitsPerPack !== undefined && data.unitsPerPack !== existing.unitsPerPack
        ? 'unitsPerPack'
        : data.packsPerBox !== undefined && data.packsPerBox !== existing.packsPerBox
          ? 'packsPerBox'
          : 'unit',
      'PACK_STRUCTURE_LOCKED',
      code.value,
    );
  }
  const action: RowAction = !existing
    ? 'CREATE'
    : existing.name !== data.name ||
        (existing.composition ?? null) !== data.composition ||
        (existing.form ?? null) !== data.form ||
        existing.active !== data.active ||
        (data.strength !== undefined && existing.strength !== data.strength) ||
        (data.unit !== undefined && existing.unit !== data.unit) ||
        (data.unitsPerPack !== undefined && existing.unitsPerPack !== data.unitsPerPack) ||
        (data.manufacturer !== undefined && existing.manufacturer !== data.manufacturer) ||
        (data.schedule !== undefined && existing.schedule !== data.schedule) ||
        (data.hsnCode !== undefined && existing.hsnCode !== data.hsnCode) ||
        (data.reorderLevel !== undefined && existing.reorderLevel !== data.reorderLevel) ||
        (data.gstRateBp !== undefined && existing.gstRateBp !== data.gstRateBp) ||
        (data.expiryStopMonths !== undefined &&
          existing.expiryStopMonths !== data.expiryStopMonths) ||
        (data.packsPerBox !== undefined && existing.packsPerBox !== data.packsPerBox) ||
        (data.packUnit !== undefined && existing.packUnit !== data.packUnit) ||
        (data.canBeSoldLoose !== undefined && existing.canBeSoldLoose !== data.canBeSoldLoose)
      ? 'UPDATE'
      : 'NONE';
  return { rowNumber: row.rowNumber, matchKey: code.value, raw, issue: null, action, data };
}

/** Optional text cell of a supplier: blank = not given (undefined, so an existing supplier is left as it is). */
function optionalSupplierText(
  cell: RawCell,
  max: number,
): { ok: true; value: string | undefined } | { ok: false; reason: string } {
  const t = textOf(cell, max);
  if (!t.ok) return t;
  return { ok: true, value: t.value === '' ? undefined : t.value };
}

function prepareSupplier(row: ParsedSheet['rows'][number], ctx: ImportContext): PreparedRow {
  const c = row.cells;
  const raw = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, jsonSafe(v)]));
  const fail = (field: string, reason: string, key = ''): PreparedRow => ({
    rowNumber: row.rowNumber,
    matchKey: key || `row-${row.rowNumber}`,
    raw,
    issue: { reason, field },
    action: null,
    data: null,
  });
  const problem = firstCellProblem(c);
  if (problem) return fail(problem.field, problem.reason);
  const code = codeOf(c.code ?? null, SUPPLIER_LIMITS.codeMax);
  if (!code.ok) return fail('code', code.reason);
  const name = textOf(c.name ?? null, SUPPLIER_LIMITS.nameMax);
  if (!name.ok) return fail('name', name.reason, code.value);
  if (name.value === '') return fail('name', 'NAME_REQUIRED', code.value);
  const contact = optionalSupplierText(c.contactPerson ?? null, SUPPLIER_LIMITS.contactPersonMax);
  if (!contact.ok) return fail('contactPerson', contact.reason, code.value);
  const phone = optionalSupplierText(c.phone ?? null, SUPPLIER_LIMITS.phoneMax);
  if (!phone.ok) return fail('phone', phone.reason, code.value);
  if (phone.value !== undefined && !SUPPLIER_LIMITS.phonePattern.test(phone.value)) {
    return fail('phone', 'PHONE_INVALID', code.value);
  }
  const email = optionalSupplierText(c.email ?? null, SUPPLIER_LIMITS.emailMax);
  if (!email.ok) return fail('email', email.reason, code.value);
  if (email.value !== undefined && !SUPPLIER_LIMITS.emailPattern.test(email.value)) {
    return fail('email', 'EMAIL_INVALID', code.value);
  }
  const address = optionalSupplierText(c.address ?? null, SUPPLIER_LIMITS.addressMax);
  if (!address.ok) return fail('address', address.reason, code.value);
  const gstin = optionalSupplierText(c.gstin ?? null, SUPPLIER_LIMITS.gstinMax);
  if (!gstin.ok) return fail('gstin', gstin.reason, code.value);
  const licence = optionalSupplierText(c.drugLicenceNo ?? null, SUPPLIER_LIMITS.drugLicenceMax);
  if (!licence.ok) return fail('drugLicenceNo', licence.reason, code.value);
  // Active: a blank cell is "not given" (a new supplier is active; an existing one is left as it is).
  const activeGiven = c.active !== null && c.active !== undefined && String(c.active).trim() !== '';
  const active = activeGiven ? activeOf(c.active ?? null) : null;
  if (active && !active.ok) return fail('active', active.reason, code.value);
  const data: SupplierData = {
    kind: 'SUPPLIERS',
    code: code.value,
    name: name.value,
    ...(contact.value !== undefined ? { contactPerson: contact.value } : {}),
    ...(phone.value !== undefined ? { phone: phone.value } : {}),
    ...(email.value !== undefined ? { email: email.value } : {}),
    ...(address.value !== undefined ? { address: address.value } : {}),
    ...(gstin.value !== undefined ? { gstin: gstin.value } : {}),
    ...(licence.value !== undefined ? { drugLicenceNo: licence.value } : {}),
    ...(active && active.ok ? { active: active.value } : {}),
  };
  const existing = ctx.suppliers.get(code.value);
  const action: RowAction = !existing
    ? 'CREATE'
    : existing.name !== data.name ||
        (data.contactPerson !== undefined && existing.contactPerson !== data.contactPerson) ||
        (data.phone !== undefined && existing.phone !== data.phone) ||
        (data.email !== undefined && existing.email !== data.email) ||
        (data.address !== undefined && existing.address !== data.address) ||
        (data.gstin !== undefined && existing.gstin !== data.gstin) ||
        (data.drugLicenceNo !== undefined && existing.drugLicenceNo !== data.drugLicenceNo) ||
        (data.active !== undefined && existing.active !== data.active)
      ? 'UPDATE'
      : 'NONE';
  return { rowNumber: row.rowNumber, matchKey: code.value, raw, issue: null, action, data };
}

/** Splits "MAIN; EAST" or "MAIN, EAST" into branch codes. */
function branchCodesOf(cell: RawCell): Read<string[]> {
  const t = textOf(cell, IMPORT_LIMITS.cellMax);
  if (!t.ok) return { ok: false, reason: 'TEXT_INVALID' };
  const parts = t.value
    .split(/[,;/\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { ok: false, reason: 'BRANCH_REQUIRED' };
  return { ok: true, value: [...new Set(parts)] };
}

/**
 * One row of the staff list (Indigo uploads it for a hospital). Create-only: a person whose email already exists is
 * left alone (unchanged). Only the ordinary staff roles of staff-import.config.ts are given; any other role is refused (ROLE_NOT_ALLOWED).
 */
function prepareStaff(row: ParsedSheet['rows'][number], ctx: ImportContext): PreparedRow {
  const c = row.cells;
  const raw = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, jsonSafe(v)]));
  const fail = (field: string, reason: string, key = ''): PreparedRow => ({
    rowNumber: row.rowNumber,
    matchKey: key || `row-${row.rowNumber}`,
    raw,
    issue: { reason, field },
    action: null,
    data: null,
  });
  const problem = firstCellProblem(c);
  if (problem) return fail(problem.field, problem.reason);
  const emailCell = textOf(c.email ?? null, STAFF_LIMITS.emailMax);
  if (!emailCell.ok) return fail('email', emailCell.reason);
  const email = emailCell.value.toLowerCase();
  if (email === '') return fail('email', 'EMAIL_REQUIRED');
  if (email.includes(' ') || !EMAIL_PATTERN.test(email)) return fail('email', 'EMAIL_INVALID');
  const name = textOf(c.name ?? null, STAFF_LIMITS.nameMax);
  if (!name.ok) return fail('name', name.reason, email);
  if (name.value === '') return fail('name', 'NAME_REQUIRED', email);
  const phoneCell = textOf(c.phone ?? null, STAFF_LIMITS.phoneMax);
  if (!phoneCell.ok) return fail('phone', phoneCell.reason, email);
  if (phoneCell.value !== '' && !PHONE_PATTERN.test(phoneCell.value)) {
    return fail('phone', 'PHONE_INVALID', email);
  }
  const roleCell = textOf(c.role ?? null, IMPORT_LIMITS.cellMax);
  if (!roleCell.ok) return fail('role', roleCell.reason, email);
  if (roleCell.value === '') return fail('role', 'ROLE_REQUIRED', email);
  const role = ctx.staff.roles.get(roleCell.value.toLowerCase());
  if (!role) return fail('role', 'ROLE_UNKNOWN', email);
  if (role.refused) return fail('role', 'ROLE_NOT_ALLOWED', email);
  const codes = branchCodesOf(c.branches ?? null);
  if (!codes.ok) return fail('branches', codes.reason, email);
  if (codes.value.length > 50) return fail('branches', 'TOO_MANY_BRANCHES', email);
  const branchIds: string[] = [];
  for (const code of codes.value) {
    const branch = ctx.branches.get(code.toLowerCase());
    if (!branch) return fail('branches', 'BRANCH_UNKNOWN', email);
    branchIds.push(branch.id);
  }
  const data: StaffData = {
    kind: 'STAFF',
    email,
    name: name.value,
    phone: phoneCell.value === '' ? null : phoneCell.value,
    roleId: role.id,
    roleCode: role.code,
    roleName: role.name,
    isDoctor: role.isDoctor,
    branchIds,
  };
  // create-only: a person who is already there is not touched
  const action: RowAction = ctx.staff.emails.has(email) ? 'NONE' : 'CREATE';
  return { rowNumber: row.rowNumber, matchKey: email, raw, issue: null, action, data };
}

/**
 * Checks every row. A row with a problem becomes an exception and is never saved. Rows that repeat
 * a code in the file are ALL exceptions (nobody can tell which one is meant), and a doctor needs
 * both visit types in the file.
 */
export function prepareRows(
  type: ImportTypeCode,
  sheet: ParsedSheet,
  ctx: ImportContext,
): PreparedRow[] {
  const prepare =
    type === 'TESTS'
      ? prepareTest
      : type === 'RADIOLOGY_SCANS'
        ? prepareRadiologyScan
        : type === 'DOCTOR_FEES'
          ? prepareFee
          : type === 'SUPPLIERS'
            ? prepareSupplier
            : type === 'STAFF'
              ? prepareStaff
              : prepareMedicine;
  const rows = sheet.rows.map((row) => prepare(row, ctx));
  if (type === 'STAFF') {
    // a short list keeps the one transaction (every password is hashed in it) short
    for (const r of rows.slice(STAFF_IMPORT_MAX_ROWS)) {
      r.issue = { reason: 'TOO_MANY_ROWS', field: 'name' };
      r.action = null;
      r.data = null;
    }
  }

  // Only rows that are fine on their own can make each other ambiguous (a row that is already an
  // exception does not take a valid row down with it).
  const counts = new Map<string, number>();
  for (const r of rows) {
    if (r.issue === null && !r.matchKey.startsWith('row-')) {
      const k = r.matchKey.toLowerCase();
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  for (const r of rows) {
    if (r.issue === null && (counts.get(r.matchKey.toLowerCase()) ?? 0) > 1) {
      r.issue = {
        reason: 'DUPLICATE_IN_FILE',
        field: type === 'DOCTOR_FEES' ? 'visitType' : 'code',
      };
      r.action = null;
      r.data = null;
    }
  }

  if (type === 'DOCTOR_FEES') {
    const kinds = new Map<string, Set<string>>();
    for (const r of rows) {
      if (r.issue === null && r.data?.kind === 'DOCTOR_FEES') {
        const k = r.data.doctorCode.toLowerCase();
        const set = kinds.get(k) ?? new Set<string>();
        set.add(r.data.visitType);
        kinds.set(k, set);
      }
    }
    for (const r of rows) {
      if (r.issue === null && r.data?.kind === 'DOCTOR_FEES') {
        // The new-visit fee is required (in the file, or already saved). The follow-up fee is optional:
        // without one, a follow-up costs the new-visit fee.
        const doctor = ctx.doctors.get(r.data.doctorCode);
        const hasNew =
          kinds.get(r.data.doctorCode.toLowerCase())?.has('NEW') === true ||
          (doctor !== undefined && ctx.newFeeDoctors.has(doctor.id));
        if (!hasNew) {
          r.issue = { reason: 'DOCTOR_NEEDS_NEW_FEE', field: 'visitType' };
          r.action = null;
          r.data = null;
        }
      }
    }
  }
  return rows;
}

// ------------------------------------------------------------------------------ the context

/** Loads what the rows are checked against (one query per kind, never one per row). */
export async function loadContext(
  tx: TenantTx,
  tenantId: string,
  type: ImportTypeCode,
  sheet: ParsedSheet,
  now: Date,
  feeScope: ImportContext['feeScope'] = { wide: true, branches: new Set() },
): Promise<ImportContext> {
  const settings = await tx.opdSettings.findUnique({ where: { tenantId } });
  const ctx: ImportContext = {
    now,
    timeZone: settings?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone,
    tests: new Map(),
    doctors: new Map(),
    fees: new Map(),
    newFeeDoctors: new Set(),
    branches: new Map(),
    doctorBranches: new Set(),
    feeScope,
    medicines: new Map(),
    suppliers: new Map(),
    staff: { emails: new Set(), roles: new Map() },
    radiologyModalities: new Set(),
  };
  const textCell = (cell: RawCell | undefined): string | null => {
    if (typeof cell === 'string') return cell.trim();
    if (typeof cell === 'number' && Number.isFinite(cell)) return String(cell);
    return null;
  };
  if (type === 'STAFF') {
    ctx.staff = await loadStaffContext(tx, tenantId);
    for (const b of await tx.branch.findMany({
      where: { tenantId, isActive: true },
      select: { id: true, code: true },
    })) {
      ctx.branches.set(b.code.toLowerCase(), { id: b.id });
    }
  }
  if (type === 'SUPPLIERS') {
    const codes = [
      ...new Set(sheet.rows.map((r) => textCell(r.cells.code)).filter((c): c is string => !!c)),
    ];
    const found = await tx.pharmacySupplier.findMany({ where: { tenantId, code: { in: codes } } });
    for (const m of found) {
      ctx.suppliers.set(m.code, {
        id: m.id,
        name: m.name,
        contactPerson: m.contactPerson,
        phone: m.phone,
        email: m.email,
        address: m.address,
        gstin: m.gstin,
        drugLicenceNo: m.drugLicenceNo,
        active: m.active,
      });
    }
  }
  if (type === 'RADIOLOGY_SCANS') {
    for (const m of await tx.radiologyHospitalModality.findMany({
      where: { tenantId, isActive: true },
      select: { modality: true },
    })) {
      ctx.radiologyModalities.add(m.modality);
    }
  }
  if (type === 'TESTS' || type === 'MEDICINES' || type === 'RADIOLOGY_SCANS') {
    const codes = [
      ...new Set(sheet.rows.map((r) => textCell(r.cells.code)).filter((c): c is string => !!c)),
    ];
    if (type === 'MEDICINES') {
      const found = await tx.medicine.findMany({ where: { tenantId, code: { in: codes } } });
      const stocked = found.length
        ? new Set(
            (
              await tx.pharmacyStockBatch.groupBy({
                by: ['medicineId'],
                where: { tenantId, medicineId: { in: found.map((m) => m.id) } },
              })
            ).map((g) => g.medicineId),
          )
        : new Set<string>();
      for (const m of found) {
        ctx.medicines.set(m.code, {
          id: m.id,
          name: m.name,
          composition: m.composition,
          form: m.form,
          active: m.active,
          strength: m.strength,
          unit: m.unit,
          unitsPerPack: m.unitsPerPack,
          manufacturer: m.manufacturer,
          schedule: m.schedule,
          hsnCode: m.hsnCode,
          reorderLevel: m.reorderLevel,
          gstRateBp: m.gstRateBp,
          expiryStopMonths: m.expiryStopMonths,
          packsPerBox: m.packsPerBox,
          packUnit: m.packUnit,
          canBeSoldLoose: m.canBeSoldLoose,
          hasStock: stocked.has(m.id),
        });
      }
    } else {
      const items = await tx.chargeItem.findMany({ where: { tenantId, code: { in: codes } } });
      const prices = items.length
        ? await tx.chargeItemPrice.findMany({
            where: { tenantId, chargeItemId: { in: items.map((i) => i.id) } },
            orderBy: { effectiveFrom: 'desc' },
            select: { chargeItemId: true, amountPaise: true, effectiveFrom: true },
          })
        : [];
      const latest = new Map<string, Latest>();
      for (const p of prices) {
        if (!latest.has(p.chargeItemId)) {
          latest.set(p.chargeItemId, {
            amountPaise: p.amountPaise,
            effectiveFrom: p.effectiveFrom,
          });
        }
      }
      const profiles =
        type === 'RADIOLOGY_SCANS' && items.length
          ? new Map(
              (
                await tx.radiologyScanProfile.findMany({
                  where: { tenantId, chargeItemId: { in: items.map((i) => i.id) } },
                })
              ).map((p) => [p.chargeItemId, p]),
            )
          : new Map<string, { contrastPossible: boolean; preparationNote: string | null }>();
      for (const i of items) {
        const profile = profiles.get(i.id);
        ctx.tests.set(i.code, {
          id: i.id,
          kind: i.kind,
          name: i.name,
          active: i.active,
          category: i.category,
          modality: i.modality,
          latest: latest.get(i.id) ?? null,
          ...(type === 'RADIOLOGY_SCANS'
            ? {
                contrastPossible: profile?.contrastPossible ?? false,
                preparationNote: profile?.preparationNote ?? null,
              }
            : {}),
        });
      }
    }
  } else {
    const codes = [
      ...new Set(
        sheet.rows.map((r) => textCell(r.cells.doctorCode)).filter((c): c is string => !!c),
      ),
    ];
    const doctors = await tx.doctorProfile.findMany({ where: { tenantId, code: { in: codes } } });
    for (const d of doctors) {
      ctx.doctors.set(d.code, { id: d.id, active: d.active });
    }
    const fees = doctors.length
      ? await tx.doctorFee.findMany({
          where: { tenantId, doctorProfileId: { in: doctors.map((d) => d.id) } },
          orderBy: { effectiveFrom: 'desc' },
          select: {
            doctorProfileId: true,
            branchId: true,
            visitType: true,
            amountPaise: true,
            effectiveFrom: true,
          },
        })
      : [];
    for (const f of fees) {
      const key = `${f.doctorProfileId}|${f.visitType}|${f.branchId ?? ''}`;
      if (!ctx.fees.has(key)) {
        ctx.fees.set(key, { amountPaise: f.amountPaise, effectiveFrom: f.effectiveFrom });
      }
      if (f.visitType === 'NEW') {
        ctx.newFeeDoctors.add(f.doctorProfileId);
      }
    }
    for (const b of await tx.branch.findMany({
      where: { tenantId },
      select: { id: true, code: true },
    })) {
      ctx.branches.set(b.code.toLowerCase(), { id: b.id });
    }
    const links = doctors.length
      ? await tx.userBranch.findMany({
          where: { tenantId, isActive: true, userId: { in: doctors.map((d) => d.userId) } },
          select: { userId: true, branchId: true },
        })
      : [];
    const profileOfUser = new Map(doctors.map((d) => [d.userId, d.id]));
    for (const l of links) {
      ctx.doctorBranches.add(`${profileOfUser.get(l.userId)}|${l.branchId}`);
    }
  }
  return ctx;
}
