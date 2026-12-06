import { PHARMACY_PERMISSION } from '../pharmacy-stock/pharmacy-stock.config';
/** Pharmacy P4(b): write-off, expired disposal, supplier returns and the stock audit. No screen text here. */
export const PHARMACY_ACTIONS_CONFIG = {
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  keyHeader: 'idempotency-key',
  reasonMax: 300,
  noteMax: 300,
  creditNoteMax: 60,
  maxReturnLines: 50,
  maxCountLines: 500,
  maxAuditBatches: 2000,
  maxAuditMedicines: 200,
  /** medicines a name, form or letter selection may match before the batches are looked up */
  maxSelectionMedicines: 5000,
  selectionTextMax: 60,
  listPageSize: 25,
  referenceReturn: 'SUPPLIER_RETURN',
  referenceAudit: 'STOCK_AUDIT',
  auditReason: 'Stock audit',
  disposalReason: 'Expired stock disposed',
} as const;

export const PHARMACY_ACTIONS_PERMISSIONS = {
  /** write off, dispose of expired stock, return to a supplier */
  writeoff: PHARMACY_PERMISSION.stockWriteoff,
  /** start an audit, enter the counts, read the audits */
  count: PHARMACY_PERMISSION.stockAdjust,
  /** approve an audit (its differences become adjustments) or cancel it */
  audit: PHARMACY_PERMISSION.stockAudit,
} as const;

export const PHARMACY_ACTIONS_AUDIT = {
  writeOff: { action: 'PHARMACY_STOCK_WRITE_OFF', entityType: 'pharmacy_stock_batches' },
  disposal: { action: 'PHARMACY_STOCK_DISPOSAL', entityType: 'pharmacy_stock_batches' },
  supplierReturn: { action: 'PHARMACY_SUPPLIER_RETURN', entityType: 'pharmacy_supplier_returns' },
  auditCreate: { action: 'PHARMACY_STOCK_AUDIT_START', entityType: 'pharmacy_stock_audits' },
  auditApprove: { action: 'PHARMACY_STOCK_AUDIT_APPROVE', entityType: 'pharmacy_stock_audits' },
  auditCancel: { action: 'PHARMACY_STOCK_AUDIT_CANCEL', entityType: 'pharmacy_stock_audits' },
} as const;

/** The kinds of notice these actions write (shown to the people who may adjust stock in the branch). */
export const PHARMACY_NOTICE_KINDS = {
  writeOff: 'STOCK_WRITE_OFF',
  disposal: 'STOCK_DISPOSAL',
  adjustment: 'STOCK_ADJUSTMENT',
  supplierReturn: 'SUPPLIER_RETURN',
  audit: 'STOCK_AUDIT',
} as const;

export type AuditStatus = 'OPEN' | 'APPROVED' | 'CANCELLED';
