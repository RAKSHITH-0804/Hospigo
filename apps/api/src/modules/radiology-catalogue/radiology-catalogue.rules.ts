import {
  CONSUMABLE_KINDS,
  RADIOLOGY_CONFIG as C,
  RADIOLOGY_MODALITY_CODES,
  type ConsumableKind,
  type RadiologyModalityCode,
} from '../radiology-core/radiology.config';
import { RadiologyRuleError } from '../radiology-core/radiology-errors';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function only(body: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!isObject(body)) {
    throw new RadiologyRuleError('body', 'NOT_AN_OBJECT');
  }
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) {
      throw new RadiologyRuleError(key, 'UNKNOWN_FIELD');
    }
  }
  return body;
}

function text(
  body: Record<string, unknown>,
  field: string,
  max: number,
  required: boolean,
): string | undefined {
  const raw = body[field];
  if (raw === undefined) {
    if (required) {
      throw new RadiologyRuleError(field, 'REQUIRED');
    }
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new RadiologyRuleError(field, 'NOT_TEXT');
  }
  const value = raw.trim();
  if (value.length === 0) {
    throw new RadiologyRuleError(field, 'REQUIRED');
  }
  if (value.length > max) {
    throw new RadiologyRuleError(field, 'TOO_LONG');
  }
  // plain words only: no control or invisible direction characters, no angle brackets
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f<>\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/.test(value)) {
    throw new RadiologyRuleError(field, 'NOT_PLAIN_TEXT');
  }
  return value;
}

function code(body: Record<string, unknown>): string {
  const value = text(body, 'code', C.codeMax, true) as string;
  if (!C.codePattern.test(value)) {
    throw new RadiologyRuleError('code', 'CODE_INVALID');
  }
  return value;
}

function integer(
  body: Record<string, unknown>,
  field: string,
  min: number,
  max: number,
): number | undefined {
  const raw = body[field];
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'number' || !Number.isInteger(raw)) {
    throw new RadiologyRuleError(field, 'NOT_A_WHOLE_NUMBER');
  }
  if (raw < min || raw > max) {
    throw new RadiologyRuleError(field, 'OUT_OF_RANGE');
  }
  return raw;
}

function bool(body: Record<string, unknown>, field: string): boolean | undefined {
  const raw = body[field];
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'boolean') {
    throw new RadiologyRuleError(field, 'NOT_TRUE_OR_FALSE');
  }
  return raw;
}

export function isModality(value: unknown): value is RadiologyModalityCode {
  return (
    typeof value === 'string' && (RADIOLOGY_MODALITY_CODES as readonly string[]).includes(value)
  );
}

function modalityOf(
  body: Record<string, unknown>,
  required: boolean,
): RadiologyModalityCode | undefined {
  const raw = body.modality;
  if (raw === undefined) {
    if (required) {
      throw new RadiologyRuleError('modality', 'REQUIRED');
    }
    return undefined;
  }
  if (!isModality(raw)) {
    throw new RadiologyRuleError('modality', 'MODALITY_INVALID');
  }
  return raw;
}

function startDate(body: Record<string, unknown>): string | undefined {
  const raw = body.priceFrom;
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'string' || !DATE.test(raw)) {
    throw new RadiologyRuleError('priceFrom', 'DATE_INVALID');
  }
  return raw;
}

// ---------------------------------------------------------------------------------------------- scans

export type ScanCreate = {
  code: string;
  name: string;
  modality: RadiologyModalityCode;
  contrastPossible: boolean;
  preparationNote: string | null;
  pricePaise?: number;
  priceFrom?: string;
};

export function parseScanCreate(raw: unknown): ScanCreate {
  const body = only(raw, [
    'code',
    'name',
    'modality',
    'contrastPossible',
    'preparationNote',
    'pricePaise',
    'priceFrom',
  ]);
  const pricePaise = integer(body, 'pricePaise', 0, C.priceMaxPaise);
  const priceFrom = startDate(body);
  if (priceFrom !== undefined && pricePaise === undefined) {
    throw new RadiologyRuleError('pricePaise', 'REQUIRED');
  }
  return {
    code: code(body),
    name: text(body, 'name', C.nameMax, true) as string,
    modality: modalityOf(body, true) as RadiologyModalityCode,
    contrastPossible: bool(body, 'contrastPossible') ?? false,
    preparationNote: text(body, 'preparationNote', C.noteMax, false) ?? null,
    ...(pricePaise !== undefined ? { pricePaise } : {}),
    ...(priceFrom !== undefined ? { priceFrom } : {}),
  };
}

export type ScanPatch = {
  name?: string;
  modality?: RadiologyModalityCode;
  active?: boolean;
  contrastPossible?: boolean;
  /** null clears the note */
  preparationNote?: string | null;
  pricePaise?: number;
  priceFrom?: string;
};

export function parseScanPatch(raw: unknown): ScanPatch {
  const body = only(raw, [
    'name',
    'modality',
    'active',
    'contrastPossible',
    'preparationNote',
    'pricePaise',
    'priceFrom',
  ]);
  const patch: ScanPatch = {};
  const name = text(body, 'name', C.nameMax, false);
  if (name !== undefined) patch.name = name;
  const modality = modalityOf(body, false);
  if (modality !== undefined) patch.modality = modality;
  const active = bool(body, 'active');
  if (active !== undefined) patch.active = active;
  const contrast = bool(body, 'contrastPossible');
  if (contrast !== undefined) patch.contrastPossible = contrast;
  if (body.preparationNote === null) {
    patch.preparationNote = null;
  } else {
    const note = text(body, 'preparationNote', C.noteMax, false);
    if (note !== undefined) patch.preparationNote = note;
  }
  const price = integer(body, 'pricePaise', 0, C.priceMaxPaise);
  if (price !== undefined) patch.pricePaise = price;
  const from = startDate(body);
  if (from !== undefined) {
    if (price === undefined) {
      throw new RadiologyRuleError('pricePaise', 'REQUIRED');
    }
    patch.priceFrom = from;
  }
  if (Object.keys(patch).length === 0) {
    throw new RadiologyRuleError('body', 'NOTHING_TO_CHANGE');
  }
  return patch;
}

// ---------------------------------------------------------------------------------------- consumables

function kindOf(body: Record<string, unknown>, required: boolean): ConsumableKind | undefined {
  const raw = body.kind;
  if (raw === undefined) {
    if (required) {
      throw new RadiologyRuleError('kind', 'REQUIRED');
    }
    return undefined;
  }
  if (typeof raw !== 'string' || !(CONSUMABLE_KINDS as readonly string[]).includes(raw)) {
    throw new RadiologyRuleError('kind', 'KIND_INVALID');
  }
  return raw as ConsumableKind;
}

export type ConsumableCreate = {
  code: string;
  name: string;
  kind: ConsumableKind;
  unit: string;
  lowStockLevel: number;
  openingQuantity: number;
};

export function parseConsumableCreate(raw: unknown): ConsumableCreate {
  const body = only(raw, ['code', 'name', 'kind', 'unit', 'lowStockLevel', 'openingQuantity']);
  return {
    code: code(body),
    name: text(body, 'name', C.nameMax, true) as string,
    kind: kindOf(body, true) as ConsumableKind,
    unit: text(body, 'unit', C.unitMax, true) as string,
    lowStockLevel: integer(body, 'lowStockLevel', 0, C.quantityMax) ?? 0,
    openingQuantity: integer(body, 'openingQuantity', 0, C.quantityMax) ?? 0,
  };
}

export type ConsumablePatch = {
  name?: string;
  kind?: ConsumableKind;
  unit?: string;
  lowStockLevel?: number;
  active?: boolean;
};

export function parseConsumablePatch(raw: unknown): ConsumablePatch {
  const body = only(raw, ['name', 'kind', 'unit', 'lowStockLevel', 'active']);
  const patch: ConsumablePatch = {};
  const name = text(body, 'name', C.nameMax, false);
  if (name !== undefined) patch.name = name;
  const kind = kindOf(body, false);
  if (kind !== undefined) patch.kind = kind;
  const unit = text(body, 'unit', C.unitMax, false);
  if (unit !== undefined) patch.unit = unit;
  const low = integer(body, 'lowStockLevel', 0, C.quantityMax);
  if (low !== undefined) patch.lowStockLevel = low;
  const active = bool(body, 'active');
  if (active !== undefined) patch.active = active;
  if (Object.keys(patch).length === 0) {
    throw new RadiologyRuleError('body', 'NOTHING_TO_CHANGE');
  }
  return patch;
}

export type ConsumableAdjust = { delta: number; reason: string };

export function parseConsumableAdjust(raw: unknown): ConsumableAdjust {
  const body = only(raw, ['delta', 'reason']);
  const delta = integer(body, 'delta', -C.quantityMax, C.quantityMax);
  if (delta === undefined) {
    throw new RadiologyRuleError('delta', 'REQUIRED');
  }
  if (delta === 0) {
    throw new RadiologyRuleError('delta', 'CANNOT_BE_ZERO');
  }
  const reason = text(body, 'reason', C.reasonMax, true) as string;
  if (reason.length < 3) {
    throw new RadiologyRuleError('reason', 'TOO_SHORT');
  }
  return { delta, reason };
}

// ---------------------------------------------------------------------------------------- HQ switch

export function parseModalitiesBody(raw: unknown): RadiologyModalityCode[] {
  const body = only(raw, ['modalities']);
  const list = body.modalities;
  if (!Array.isArray(list)) {
    throw new RadiologyRuleError('modalities', 'NOT_A_LIST');
  }
  const out = [...new Set(list.map((m) => (typeof m === 'string' ? m.trim().toUpperCase() : m)))];
  if (!out.every(isModality)) {
    throw new RadiologyRuleError('modalities', 'MODALITY_INVALID');
  }
  return out as RadiologyModalityCode[];
}
