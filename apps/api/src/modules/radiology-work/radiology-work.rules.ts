import {
  RADIOLOGY_CONFIG as C,
  STUDY_STATUSES,
  type StudyStatus,
} from '../radiology-core/radiology.config';
import { RadiologyRuleError } from '../radiology-core/radiology-errors';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function only(body: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (body === undefined || body === null) {
    return {};
  }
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

function optionalBoolean(body: Record<string, unknown>, field: string): boolean | undefined {
  const raw = body[field];
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'boolean') {
    throw new RadiologyRuleError(field, 'NOT_TRUE_OR_FALSE');
  }
  return raw;
}

export type ConsentInput = { note: string | null };

export function parseConsent(raw: unknown): ConsentInput {
  const body = only(raw, ['note']);
  const note = body.note;
  if (note === undefined || note === null) {
    return { note: null };
  }
  if (typeof note !== 'string') {
    throw new RadiologyRuleError('note', 'NOT_TEXT');
  }
  const trimmed = note.trim();
  if (trimmed.length > C.noteMax) {
    throw new RadiologyRuleError('note', 'TOO_LONG');
  }
  return { note: trimmed === '' ? null : trimmed };
}

export function parseStart(raw: unknown): { contrastUsed: boolean } {
  const body = only(raw, ['contrastUsed']);
  const contrastUsed = optionalBoolean(body, 'contrastUsed');
  if (contrastUsed === undefined) {
    throw new RadiologyRuleError('contrastUsed', 'REQUIRED');
  }
  return { contrastUsed };
}

export type UsageLine = { consumableId: string; quantity: number };
export type CompleteInput = { contrastUsed: boolean | undefined; usage: UsageLine[] };

export function parseComplete(raw: unknown): CompleteInput {
  const body = only(raw, ['contrastUsed', 'usage']);
  const contrastUsed = optionalBoolean(body, 'contrastUsed');
  const list = body.usage ?? [];
  if (!Array.isArray(list)) {
    throw new RadiologyRuleError('usage', 'NOT_A_LIST');
  }
  if (list.length > C.usageLinesMax) {
    throw new RadiologyRuleError('usage', 'TOO_MANY_LINES');
  }
  const usage: UsageLine[] = list.map((entry) => {
    if (!isObject(entry)) {
      throw new RadiologyRuleError('usage', 'NOT_AN_OBJECT');
    }
    for (const key of Object.keys(entry)) {
      if (key !== 'consumableId' && key !== 'quantity') {
        throw new RadiologyRuleError('usage', 'UNKNOWN_FIELD');
      }
    }
    const { consumableId, quantity } = entry;
    if (typeof consumableId !== 'string' || !C.idPattern.test(consumableId)) {
      throw new RadiologyRuleError('usage.consumableId', 'INVALID');
    }
    if (
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > C.usageQuantityMax
    ) {
      throw new RadiologyRuleError('usage.quantity', 'OUT_OF_RANGE');
    }
    return { consumableId, quantity };
  });
  if (new Set(usage.map((u) => u.consumableId)).size !== usage.length) {
    throw new RadiologyRuleError('usage', 'DUPLICATE_ITEM');
  }
  return { contrastUsed, usage };
}

/** "status=BILLED,IN_PROGRESS": the steps to list. Nothing given means the scans still to do. */
export function parseStatusFilter(raw: string | undefined, fallback: StudyStatus[]): StudyStatus[] {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const parts = [...new Set(raw.split(',').map((p) => p.trim().toUpperCase()))];
  if (!parts.every((p): p is StudyStatus => (STUDY_STATUSES as readonly string[]).includes(p))) {
    throw new RadiologyRuleError('status', 'STATUS_INVALID');
  }
  return parts;
}

/** The Date column sort of a list: date_asc (oldest first) or date_desc (newest first). Anything else is refused. */
export function parseDateSort(raw: string | undefined, fallback: 'asc' | 'desc'): 'asc' | 'desc' {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  if (raw === 'date_asc') {
    return 'asc';
  }
  if (raw === 'date_desc') {
    return 'desc';
  }
  throw new RadiologyRuleError('sort', 'SORT_INVALID');
}
