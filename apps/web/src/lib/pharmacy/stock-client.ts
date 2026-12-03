import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  PHARMACY_STOCK_ROUTES as R,
  type BatchDetail,
  type BatchFilter,
  type BatchesResponse,
  type OverviewFilter,
  type OverviewResponse,
  type PreviewResponse,
  type ReceiptBodyInput,
  type ReceiptDetail,
  type ReceiptLineInput,
  type ReceiptResult,
  type ReceiptsResponse,
  type StockSettings,
} from './stock-types';

/** Browser calls to the Next route handlers of the Stock tab. Tokens never reach the browser. */

const withQuery = (path: string, params: URLSearchParams): string => {
  const text = params.toString();
  return text ? `${path}?${text}` : path;
};

export function listOverview(query: {
  q: string;
  filter: OverviewFilter;
  page: number;
}): Promise<PatientsApiResult<OverviewResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.filter !== 'all') params.set('filter', query.filter);
  if (query.page > 1) params.set('page', String(query.page));
  return patientsApi<OverviewResponse>(withQuery(R.overview, params));
}

export function listBatches(query: {
  q: string;
  filter: BatchFilter;
  page: number;
  medicineId?: string;
}): Promise<PatientsApiResult<BatchesResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.filter !== 'available') params.set('filter', query.filter);
  if (query.medicineId) params.set('medicineId', query.medicineId);
  if (query.page > 1) params.set('page', String(query.page));
  return patientsApi<BatchesResponse>(withQuery(R.batches, params));
}

export function getBatch(id: string): Promise<PatientsApiResult<BatchDetail>> {
  return patientsApi<BatchDetail>(`${R.batches}/${encodeURIComponent(id)}`);
}

export function adjustBatch(
  id: string,
  body: { delta: number; reason: string; idempotencyKey: string },
): Promise<PatientsApiResult<BatchDetail>> {
  return patientsApi<BatchDetail>(`${R.batches}/${encodeURIComponent(id)}/adjust`, {
    method: 'POST',
    body,
  });
}

export function listReceipts(query: {
  q: string;
  page: number;
}): Promise<PatientsApiResult<ReceiptsResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.page > 1) params.set('page', String(query.page));
  return patientsApi<ReceiptsResponse>(withQuery(R.receipts, params));
}

export function getReceipt(id: string): Promise<PatientsApiResult<ReceiptDetail>> {
  return patientsApi<ReceiptDetail>(`${R.receipts}/${encodeURIComponent(id)}`);
}

export function previewReceipt(
  lines: ReceiptLineInput[],
  signal?: AbortSignal,
): Promise<PatientsApiResult<PreviewResponse>> {
  return patientsApi<PreviewResponse>(R.preview, { method: 'POST', body: { lines }, signal });
}

export function saveReceipt(body: ReceiptBodyInput): Promise<PatientsApiResult<ReceiptResult>> {
  return patientsApi<ReceiptResult>(R.receipts, { method: 'POST', body });
}

export function saveStockSettings(
  expiringSoonDays: number,
): Promise<PatientsApiResult<StockSettings>> {
  return patientsApi<StockSettings>(R.settings, { method: 'PUT', body: { expiringSoonDays } });
}
