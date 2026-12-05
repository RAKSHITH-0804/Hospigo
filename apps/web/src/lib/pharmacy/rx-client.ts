import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  PHARMACY_RX_ROUTES as R,
  type RxDetail,
  type RxFilter,
  type RxLineView,
  type RxList,
  type RxLog,
  type RxMark,
} from './rx-types';

/** Browser calls to the Next route handlers of the prescription inbox. Tokens never reach the browser. */

export function listPrescriptions(query: {
  q: string;
  filter: RxFilter;
  page: number;
}): Promise<PatientsApiResult<RxList>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.filter !== 'open') params.set('filter', query.filter);
  if (query.page > 1) params.set('page', String(query.page));
  const text = params.toString();
  return patientsApi<RxList>(text ? `${R.list}?${text}` : R.list);
}

export const getPrescription = (id: string): Promise<PatientsApiResult<RxDetail>> =>
  patientsApi<RxDetail>(`${R.list}/${encodeURIComponent(id)}`);

export const markLine = (itemId: string, state: RxMark): Promise<PatientsApiResult<RxLineView>> =>
  patientsApi<RxLineView>(`${R.line}/${encodeURIComponent(itemId)}/state`, {
    method: 'PUT',
    body: { state },
  });

export const listViewLog = (page: number): Promise<PatientsApiResult<RxLog>> =>
  patientsApi<RxLog>(page > 1 ? `${R.viewLog}?page=${page}` : R.viewLog);

export const saveValidDays = (
  prescriptionValidDays: number,
): Promise<PatientsApiResult<{ prescriptionValidDays: number }>> =>
  patientsApi<{ prescriptionValidDays: number }>(R.settings, {
    method: 'PUT',
    body: { prescriptionValidDays },
  });
