import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  RADIOLOGY_ROUTES,
  type ConsumableInput,
  type ConsumableRow,
  type ConsumablesResponse,
  type PendingScansResponse,
  type ScanActiveFilter,
  type ScanInput,
  type ScanRow,
  type ScansResponse,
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
}): Promise<PatientsApiResult<ConsumablesResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.kind) params.set('kind', query.kind);
  if (query.lowOnly) params.set('low', 'true');
  if (query.page > 1) params.set('page', String(query.page));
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
