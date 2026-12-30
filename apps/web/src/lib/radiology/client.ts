import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import type {
  BillTestsPayload,
  BillTestsResponse,
  PendingTestsResponse,
} from '@/lib/opd/tests-types';
import {
  RADIOLOGY_ROUTES,
  type CompleteStudyResponse,
  type ConsumableInput,
  type ConsumableRow,
  type ConsumablesResponse,
  type PendingScansResponse,
  type ReceptionOrderBody,
  type ReceptionOrderResponse,
  type RadiologySettings,
  type ReportNotices,
  type ReportSavedResponse,
  type TypedReportData,
  type TypedReportInput,
  type RadiologyBillResponse,
  type ReceiptsResponse,
  type ReportVersionsResponse,
  type ScanActiveFilter,
  type ScanInput,
  type ScanStatusResponse,
  type ScanRow,
  type ShareReportResponse,
  type SummaryResponse,
  type ScansResponse,
  type StudiesResponse,
  type StudyDetail,
  type StudyUsageLine,
} from './types';

/** Browser calls to the Radiology route handlers. Tokens never reach the browser. */

export function loadPendingScans(): Promise<PatientsApiResult<PendingScansResponse>> {
  return patientsApi<PendingScansResponse>(RADIOLOGY_ROUTES.pending);
}

export function listScans(query: {
  q: string;
  modality: string;
  active: ScanActiveFilter;
  page: number;
}): Promise<PatientsApiResult<ScansResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.modality) params.set('modality', query.modality);
  if (query.active) params.set('active', query.active);
  if (query.page > 1) params.set('page', String(query.page));
  const text = params.toString();
  return patientsApi<ScansResponse>(`${RADIOLOGY_ROUTES.scans}${text ? `?${text}` : ''}`);
}

export function createScan(body: ScanInput): Promise<PatientsApiResult<ScanRow>> {
  return patientsApi<ScanRow>(RADIOLOGY_ROUTES.scans, { method: 'POST', body });
}

export function updateScan(id: string, body: ScanInput): Promise<PatientsApiResult<ScanRow>> {
  return patientsApi<ScanRow>(`${RADIOLOGY_ROUTES.scans}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body,
  });
}

export function listConsumables(query: {
  q: string;
  kind: string;
  lowOnly: boolean;
  page: number;
  activeOnly?: boolean;
  pageSize?: number;
}): Promise<PatientsApiResult<ConsumablesResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.kind) params.set('kind', query.kind);
  if (query.lowOnly) params.set('low', 'true');
  if (query.page > 1) params.set('page', String(query.page));
  if (query.activeOnly) params.set('active', 'true');
  if (query.pageSize) params.set('pageSize', String(query.pageSize));
  const text = params.toString();
  return patientsApi<ConsumablesResponse>(
    `${RADIOLOGY_ROUTES.consumables}${text ? `?${text}` : ''}`,
  );
}

export function createConsumable(body: ConsumableInput): Promise<PatientsApiResult<ConsumableRow>> {
  return patientsApi<ConsumableRow>(RADIOLOGY_ROUTES.consumables, { method: 'POST', body });
}

export function updateConsumable(
  id: string,
  body: ConsumableInput,
): Promise<PatientsApiResult<ConsumableRow>> {
  return patientsApi<ConsumableRow>(`${RADIOLOGY_ROUTES.consumables}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body,
  });
}

export function adjustConsumable(
  id: string,
  body: { delta: number; reason: string },
): Promise<PatientsApiResult<ConsumableRow>> {
  return patientsApi<ConsumableRow>(
    `${RADIOLOGY_ROUTES.consumables}/${encodeURIComponent(id)}/adjust`,
    { method: 'POST', body },
  );
}

/** Bill the scans the patient will take. One idempotency key per attempt; the caller keeps it on retries. */
export function billScans(
  visitId: string,
  payload: BillTestsPayload,
): Promise<PatientsApiResult<RadiologyBillResponse>> {
  return patientsApi<RadiologyBillResponse>(RADIOLOGY_ROUTES.billScans(visitId), {
    method: 'POST',
    body: payload,
  });
}

/** The scan-only desk bills through the Radiology route; the answer is given the shape of the OPD bill answer. */
export async function billScansAsTests(
  visitId: string,
  payload: BillTestsPayload,
): Promise<PatientsApiResult<BillTestsResponse>> {
  const result = await billScans(visitId, payload);
  return result.ok
    ? {
        ok: true,
        data: {
          replayed: result.data.replayed,
          visitId: result.data.visitId,
          bill: result.data.bill,
          orders: [],
          scans: result.data.scans,
        },
      }
    : result;
}

/** Lab tests and scans to bill, in one list (the reception). */
export function loadHubPending(
  signal?: AbortSignal,
): Promise<PatientsApiResult<PendingTestsResponse>> {
  return patientsApi<PendingTestsResponse>(RADIOLOGY_ROUTES.hubPending, { signal });
}

/** ONE bill and ONE receipt for the lab tests and the scans the patient takes. */
export function billHub(
  visitId: string,
  payload: BillTestsPayload,
): Promise<PatientsApiResult<BillTestsResponse>> {
  return patientsApi<BillTestsResponse>(RADIOLOGY_ROUTES.hubBill(visitId), {
    method: 'POST',
    body: payload,
  });
}

export function listReceipts(query: {
  q: string;
  page: number;
}): Promise<PatientsApiResult<ReceiptsResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.page > 1) params.set('page', String(query.page));
  const text = params.toString();
  return patientsApi<ReceiptsResponse>(`${RADIOLOGY_ROUTES.hubReceipts}${text ? `?${text}` : ''}`);
}

export function listStudies(query: {
  status: string;
  q: string;
  page: number;
  /** The Date column: oldest first (asc) or newest first (desc). The API's own default is oldest first. */
  sort?: 'asc' | 'desc';
}): Promise<PatientsApiResult<StudiesResponse>> {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.q) params.set('q', query.q);
  if (query.sort) params.set('sort', query.sort === 'desc' ? 'date_desc' : 'date_asc');
  if (query.page > 1) params.set('page', String(query.page));
  const text = params.toString();
  return patientsApi<StudiesResponse>(`${RADIOLOGY_ROUTES.studies}${text ? `?${text}` : ''}`);
}

export function listScanStatus(query: {
  status: string;
  q: string;
  doctorId: string;
  page: number;
  sort: 'asc' | 'desc';
}): Promise<PatientsApiResult<ScanStatusResponse>> {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.q) params.set('q', query.q);
  if (query.doctorId) params.set('doctorId', query.doctorId);
  params.set('sort', query.sort === 'desc' ? 'date_desc' : 'date_asc');
  if (query.page > 1) params.set('page', String(query.page));
  return patientsApi<ScanStatusResponse>(`${RADIOLOGY_ROUTES.status}?${params.toString()}`);
}

const studyPath = (id: string) => `${RADIOLOGY_ROUTES.studies}/${encodeURIComponent(id)}`;

export function loadStudy(id: string): Promise<PatientsApiResult<StudyDetail>> {
  return patientsApi<StudyDetail>(studyPath(id));
}

export function recordConsent(
  id: string,
  note: string,
): Promise<PatientsApiResult<{ studyId: string; consentRecorded: boolean; replayed: boolean }>> {
  return patientsApi(`${studyPath(id)}/consent`, {
    method: 'POST',
    body: note.trim() ? { note: note.trim() } : {},
  });
}

export function startStudy(
  id: string,
  contrastUsed: boolean,
): Promise<PatientsApiResult<StudyDetail>> {
  return patientsApi<StudyDetail>(`${studyPath(id)}/start`, {
    method: 'POST',
    body: { contrastUsed },
  });
}

export function completeStudy(
  id: string,
  body: { contrastUsed?: boolean; usage: StudyUsageLine[] },
): Promise<PatientsApiResult<CompleteStudyResponse>> {
  return patientsApi<CompleteStudyResponse>(`${studyPath(id)}/complete`, {
    method: 'POST',
    body,
  });
}

export function listReportVersions(id: string): Promise<PatientsApiResult<ReportVersionsResponse>> {
  return patientsApi<ReportVersionsResponse>(`${studyPath(id)}/reports`);
}

/** Tell the patient (WhatsApp) that the report is ready. The API keeps no number and refuses a second send within a minute. */
export function shareReport(reportId: string): Promise<PatientsApiResult<ShareReportResponse>> {
  return patientsApi<ShareReportResponse>(RADIOLOGY_ROUTES.share(reportId), { method: 'POST' });
}

/** The admin totals for a range of days (both dates are optional: the last 30 days by default). */
export function loadSummary(range: {
  from: string;
  to: string;
}): Promise<PatientsApiResult<SummaryResponse>> {
  const params = new URLSearchParams();
  if (range.from) params.set('from', range.from);
  if (range.to) params.set('to', range.to);
  const text = params.toString();
  return patientsApi<SummaryResponse>(`${RADIOLOGY_ROUTES.summary}${text ? `?${text}` : ''}`);
}

/** The radiologist types the first report of a scan (Findings and Impression). */
export function saveTypedReport(
  studyId: string,
  body: TypedReportInput,
): Promise<PatientsApiResult<ReportSavedResponse>> {
  return patientsApi<ReportSavedResponse>(RADIOLOGY_ROUTES.typedReport(studyId), {
    method: 'POST',
    body,
  });
}

/** The typed report edited as a new version (a reason is required). */
export function editTypedReport(
  studyId: string,
  body: TypedReportInput,
): Promise<PatientsApiResult<ReportSavedResponse>> {
  return patientsApi<ReportSavedResponse>(RADIOLOGY_ROUTES.typedReport(studyId), {
    method: 'PUT',
    body,
  });
}

/** The text of a typed report (fills the editor). */
export function loadTypedReport(reportId: string): Promise<PatientsApiResult<TypedReportData>> {
  return patientsApi<TypedReportData>(RADIOLOGY_ROUTES.reportPrintData(reportId));
}

/** The doctor's unseen "New scan report" notices. */
export function loadReportNotices(): Promise<PatientsApiResult<ReportNotices>> {
  return patientsApi<ReportNotices>(RADIOLOGY_ROUTES.notices);
}

export function loadRadiologySettings(): Promise<PatientsApiResult<RadiologySettings>> {
  return patientsApi<RadiologySettings>(RADIOLOGY_ROUTES.settings);
}

export function saveRadiologySettings(
  body: Pick<RadiologySettings, 'autoSend'>,
): Promise<PatientsApiResult<RadiologySettings>> {
  return patientsApi<RadiologySettings>(RADIOLOGY_ROUTES.settings, { method: 'PUT', body });
}

/** The reception raises a scan order without a consultation. The bill and the payment follow in Tests to bill. */
export function createReceptionOrder(
  body: ReceptionOrderBody,
): Promise<PatientsApiResult<ReceptionOrderResponse>> {
  return patientsApi<ReceptionOrderResponse>(RADIOLOGY_ROUTES.receptionOrder, {
    method: 'POST',
    body,
  });
}
