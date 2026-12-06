import { isRealDate } from '../opd-prices/local-date';
import type { EntryUnit } from '../pharmacy-stock/engine/stock-money';
import { MedicineRuleError } from '../pharmacy-stock/pharmacy-medicines.rules';
import { PHARMACY_PO_CONFIG as C } from './pharmacy-purchase-orders.config';

/** Shape and type checks of the purchase order request bodies. The service and the database check the rest. */

const err = (field: string, reason: string): never => {
  throw new MedicineRuleError(field, reason);
};

function objectOf(
  body: unknown,
  known: ReadonlyArray<string>,
  field = 'body',
): Record<string, unknown> {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return err(field, 'BODY_INVALID');
  }
  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!known.includes(key)) err(field === 'body' ? key : `${field}.${key}`, 'FIELD_UNKNOWN');
  }
  return record;
}

const idOf = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !C.idPattern.test(v)) return err(field, 'ID_INVALID');
  return v;
};

function whole(v: unknown, field: string, min: number): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min) {
    return err(field, 'NUMBER_INVALID');
  }
  return v;
}

function noteOf(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') return err('note', 'TEXT_INVALID');
  const t = v.trim();
  if (t.length > C.noteMax) return err('note', 'TOO_LONG');
  return t === '' ? null : t;
}

function dateOf(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !isRealDate(v)) return err('expectedDate', 'DATE_INVALID');
  return v;
}

export type PoLineInput = {
  lineId: string | null;
  medicineId: string;
  enteredUnit: EntryUnit;
  enteredQuantity: number;
  expectedPricePaise: number | null;
};
export type PoBody = {
  supplierId: string;
  note: string | null;
  expectedDate: string | null;
  lines: PoLineInput[];
};

function parseLines(raw: unknown, allowLineId: boolean): PoLineInput[] {
  if (!Array.isArray(raw) || raw.length === 0) return err('lines', 'NO_LINES');
  if (raw.length > C.maxLines) return err('lines', 'TOO_MANY_LINES');
  return raw.map((entry, i) => {
    const at = `lines.${i}`;
    const l = objectOf(
      entry,
      allowLineId
        ? ['lineId', 'medicineId', 'enteredUnit', 'enteredQuantity', 'expectedPricePaise']
        : ['medicineId', 'enteredUnit', 'enteredQuantity', 'expectedPricePaise'],
      at,
    );
    const unit = l.enteredUnit;
    if (typeof unit !== 'string' || !(C.entryUnits as readonly string[]).includes(unit)) {
      return err(`${at}.enteredUnit`, 'UNIT_INVALID');
    }
    return {
      lineId: l.lineId === undefined || l.lineId === null ? null : idOf(l.lineId, `${at}.lineId`),
      medicineId: idOf(l.medicineId, `${at}.medicineId`),
      enteredUnit: unit as EntryUnit,
      enteredQuantity: whole(l.enteredQuantity, `${at}.enteredQuantity`, 1),
      expectedPricePaise:
        l.expectedPricePaise === undefined || l.expectedPricePaise === null
          ? null
          : whole(l.expectedPricePaise, `${at}.expectedPricePaise`, 0),
    };
  });
}

function createKeyOf(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') return err('idempotencyKey', 'KEY_INVALID');
  return v;
}

export function parseCreate(body: unknown): PoBody & { idempotencyKey: string | null } {
  const o = objectOf(body, ['supplierId', 'note', 'expectedDate', 'lines', 'idempotencyKey']);
  return {
    idempotencyKey: createKeyOf(o.idempotencyKey),
    supplierId: idOf(o.supplierId, 'supplierId'),
    note: noteOf(o.note),
    expectedDate: dateOf(o.expectedDate) ?? null,
    lines: parseLines(o.lines, false),
  };
}

/** A change to a DRAFT: the same fields; a line with a lineId is updated, one without is new, one left out is removed. */
export function parseUpdate(body: unknown): PoBody {
  const o = objectOf(body, ['supplierId', 'note', 'expectedDate', 'lines']);
  return {
    supplierId: idOf(o.supplierId, 'supplierId'),
    note: noteOf(o.note),
    expectedDate: dateOf(o.expectedDate) ?? null,
    lines: parseLines(o.lines, true),
  };
}

export type PoReceiveLine = {
  poLineId: string;
  batchNumber: string;
  expiry: string;
  enteredUnit: string;
  enteredQuantity: number;
  freeQuantity: number;
  enteredPricePaise: number;
  mrpPerPackPaise: number;
};
export type PoReceiveBody = {
  supplierInvoiceNo: string;
  receivedDate: string;
  note: string | null;
  idempotencyKey: string | null;
  lines: PoReceiveLine[];
};

/** The delivery against an order: like a goods receipt, but every line names the order line instead of the medicine. */
export function parsePoReceive(body: unknown): PoReceiveBody {
  const o = objectOf(body, [
    'supplierInvoiceNo',
    'receivedDate',
    'note',
    'idempotencyKey',
    'lines',
  ]);
  if (typeof o.supplierInvoiceNo !== 'string' || o.supplierInvoiceNo.trim() === '') {
    return err('supplierInvoiceNo', 'REQUIRED');
  }
  if (typeof o.receivedDate !== 'string') return err('receivedDate', 'REQUIRED');
  let key: string | null = null;
  if (o.idempotencyKey !== undefined && o.idempotencyKey !== null) {
    if (typeof o.idempotencyKey !== 'string') return err('idempotencyKey', 'KEY_INVALID');
    key = o.idempotencyKey;
  }
  if (!Array.isArray(o.lines) || o.lines.length === 0) return err('lines', 'NO_LINES');
  if (o.lines.length > C.maxLines) return err('lines', 'TOO_MANY_LINES');
  const lines = o.lines.map((entry, i) => {
    const at = `lines.${i}`;
    const l = objectOf(
      entry,
      [
        'poLineId',
        'batchNumber',
        'expiry',
        'enteredUnit',
        'enteredQuantity',
        'freeQuantity',
        'enteredPricePaise',
        'mrpPerPackPaise',
      ],
      at,
    );
    if (typeof l.batchNumber !== 'string') return err(`${at}.batchNumber`, 'REQUIRED');
    if (typeof l.expiry !== 'string') return err(`${at}.expiry`, 'EXPIRY_INVALID');
    if (typeof l.enteredUnit !== 'string') return err(`${at}.enteredUnit`, 'ENTRY_UNIT_INVALID');
    return {
      poLineId: idOf(l.poLineId, `${at}.poLineId`),
      batchNumber: l.batchNumber,
      expiry: l.expiry,
      enteredUnit: l.enteredUnit,
      enteredQuantity: whole(l.enteredQuantity, `${at}.enteredQuantity`, 0),
      freeQuantity:
        l.freeQuantity === undefined ? 0 : whole(l.freeQuantity, `${at}.freeQuantity`, 0),
      enteredPricePaise: whole(l.enteredPricePaise, `${at}.enteredPricePaise`, 0),
      mrpPerPackPaise: whole(l.mrpPerPackPaise, `${at}.mrpPerPackPaise`, 1),
    };
  });
  return {
    supplierInvoiceNo: o.supplierInvoiceNo,
    receivedDate: o.receivedDate,
    note: noteOf(o.note),
    idempotencyKey: key,
    lines,
  };
}
