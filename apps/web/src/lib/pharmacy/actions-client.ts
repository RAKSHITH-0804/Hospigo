import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  PHARMACY_ACTION_ROUTES as R,
  type ActionResult,
  type AuditDetail,
  type AuditSelection,
  type AuditSummary,
  type Paged,
  type ReturnDetail,
  type ReturnLineInput,
  type ReturnSummary,
} from './actions-types';

/** Browser calls to the Next route handlers of the stock changes. Tokens never reach the browser. */

const pageQuery = (path: string, page: number): string =>
  page > 1 ? `${path}?page=${page}` : path;
const idPath = (base: string, id: string, tail = ''): string =>
  `${base}/${encodeURIComponent(id)}${tail}`;

export const writeOffBatch = (body: {
  batchId: string;
  quantityUnits: number;
  reason: string;
  idempotencyKey: string;
}): Promise<PatientsApiResult<ActionResult>> =>
  patientsApi<ActionResult>(R.writeOffs, { method: 'POST', body });

export const disposeBatch = (body: {
  batchId: string;
  quantityUnits?: number;
  reason?: string;
  idempotencyKey: string;
}): Promise<PatientsApiResult<ActionResult>> =>
  patientsApi<ActionResult>(R.disposals, { method: 'POST', body });

export const createReturn = (body: {
  supplierId: string;
  creditNoteNo: string;
  note: string;
  lines: ReturnLineInput[];
  idempotencyKey: string;
}): Promise<PatientsApiResult<ReturnDetail>> =>
  patientsApi<ReturnDetail>(R.returns, {
    method: 'POST',
    body: {
      supplierId: body.supplierId,
      ...(body.creditNoteNo.trim() ? { creditNoteNo: body.creditNoteNo.trim() } : {}),
      ...(body.note.trim() ? { note: body.note.trim() } : {}),
      lines: body.lines,
      idempotencyKey: body.idempotencyKey,
    },
  });

export const listReturns = (page: number): Promise<PatientsApiResult<Paged<ReturnSummary>>> =>
  patientsApi<Paged<ReturnSummary>>(pageQuery(R.returns, page));

export const getReturn = (id: string): Promise<PatientsApiResult<ReturnDetail>> =>
  patientsApi<ReturnDetail>(idPath(R.returns, id));

export const startAudit = (selection: AuditSelection): Promise<PatientsApiResult<AuditDetail>> =>
  patientsApi<AuditDetail>(R.audits, {
    method: 'POST',
    body: {
      ...(selection.note.trim() ? { note: selection.note.trim() } : {}),
      ...(selection.q.trim() ? { q: selection.q.trim() } : {}),
      ...(selection.category.trim() ? { category: selection.category.trim() } : {}),
      ...(selection.letterFrom ? { letterFrom: selection.letterFrom } : {}),
      ...(selection.letterTo ? { letterTo: selection.letterTo } : {}),
    },
  });

export const listAudits = (page: number): Promise<PatientsApiResult<Paged<AuditSummary>>> =>
  patientsApi<Paged<AuditSummary>>(pageQuery(R.audits, page));

export const getAudit = (id: string): Promise<PatientsApiResult<AuditDetail>> =>
  patientsApi<AuditDetail>(idPath(R.audits, id));

export const saveCounts = (
  id: string,
  lines: Array<{ lineId: string; countedUnits: number }>,
): Promise<PatientsApiResult<AuditDetail>> =>
  patientsApi<AuditDetail>(idPath(R.audits, id, '/counts'), { method: 'PUT', body: { lines } });

export const approveAudit = (id: string): Promise<PatientsApiResult<AuditDetail>> =>
  patientsApi<AuditDetail>(idPath(R.audits, id, '/approve'), { method: 'POST', body: {} });

export const cancelAudit = (id: string): Promise<PatientsApiResult<AuditDetail>> =>
  patientsApi<AuditDetail>(idPath(R.audits, id, '/cancel'), { method: 'POST', body: {} });
