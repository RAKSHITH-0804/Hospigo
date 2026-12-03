import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  PHARMACY_MEDICINE_ROUTES,
  type MedicineActiveFilter,
  type MedicineBranchFilter,
  type MedicineInput,
  type MedicineRow,
  type MedicinesResponse,
} from './types';

/** Browser calls to the Next route handlers of the Medicines tab. Tokens never reach the browser. */

export type MedicinesQuery = {
  q: string;
  active: MedicineActiveFilter;
  schedule: string;
  branchEnabled: MedicineBranchFilter;
  branchId: string;
  page: number;
};

export function listMedicines(
  query: MedicinesQuery,
): Promise<PatientsApiResult<MedicinesResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.active) params.set('active', query.active);
  if (query.schedule) params.set('schedule', query.schedule);
  if (query.branchEnabled && query.branchId) {
    params.set('branchEnabled', query.branchEnabled);
    params.set('branchId', query.branchId);
  }
  if (query.page > 1) params.set('page', String(query.page));
  const text = params.toString();
  return patientsApi<MedicinesResponse>(
    `${PHARMACY_MEDICINE_ROUTES.list}${text ? `?${text}` : ''}`,
  );
}

export function createMedicine(body: MedicineInput): Promise<PatientsApiResult<MedicineRow>> {
  return patientsApi<MedicineRow>(PHARMACY_MEDICINE_ROUTES.list, { method: 'POST', body });
}

export function updateMedicine(
  id: string,
  body: Partial<MedicineInput>,
): Promise<PatientsApiResult<MedicineRow>> {
  return patientsApi<MedicineRow>(`${PHARMACY_MEDICINE_ROUTES.list}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body,
  });
}

export function setMedicineBranch(
  id: string,
  branchId: string,
  enabled: boolean,
): Promise<PatientsApiResult<MedicineRow>> {
  return patientsApi<MedicineRow>(
    `${PHARMACY_MEDICINE_ROUTES.list}/${encodeURIComponent(id)}/branches/${encodeURIComponent(branchId)}`,
    { method: 'PUT', body: { enabled } },
  );
}
