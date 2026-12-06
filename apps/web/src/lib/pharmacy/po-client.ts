import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  PHARMACY_PO_ROUTES as R,
  type PoAction,
  type PoBodyInput,
  type PoDeliveryBody,
  type PoDeliveryResult,
  type PoDetail,
  type PoList,
  type PoSettings,
  type PoStatus,
  type PriceHistory,
} from './po-types';

/** Browser calls to the Next route handlers of the purchase orders. Tokens never reach the browser. */

export function listOrders(query: {
  status: PoStatus | 'ALL';
  q: string;
  page: number;
}): Promise<PatientsApiResult<PoList>> {
  const params = new URLSearchParams();
  if (query.status !== 'ALL') params.set('status', query.status);
  if (query.q) params.set('q', query.q);
  if (query.page > 1) params.set('page', String(query.page));
  const text = params.toString();
  return patientsApi<PoList>(text ? `${R.list}?${text}` : R.list);
}

export const getOrder = (id: string): Promise<PatientsApiResult<PoDetail>> =>
  patientsApi<PoDetail>(`${R.list}/${encodeURIComponent(id)}`);

export const createOrder = (
  body: PoBodyInput,
  idempotencyKey: string,
): Promise<PatientsApiResult<PoDetail>> =>
  patientsApi<PoDetail>(R.list, { method: 'POST', body: { ...body, idempotencyKey } });

export const changeOrder = (id: string, body: PoBodyInput): Promise<PatientsApiResult<PoDetail>> =>
  patientsApi<PoDetail>(`${R.list}/${encodeURIComponent(id)}`, { method: 'PUT', body });

export const orderAction = (id: string, action: PoAction): Promise<PatientsApiResult<PoDetail>> =>
  patientsApi<PoDetail>(`${R.list}/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
    body: {},
  });

export const receiveAgainstOrder = (
  id: string,
  body: PoDeliveryBody,
): Promise<PatientsApiResult<PoDeliveryResult>> =>
  patientsApi<PoDeliveryResult>(`${R.list}/${encodeURIComponent(id)}/receive`, {
    method: 'POST',
    body,
  });

export const getPriceHistory = (medicineId: string): Promise<PatientsApiResult<PriceHistory>> =>
  patientsApi<PriceHistory>(`${R.medicines}/${encodeURIComponent(medicineId)}/supplier-prices`);

export const getOrderSettings = (): Promise<PatientsApiResult<PoSettings>> =>
  patientsApi<PoSettings>(R.settings);

export const saveOrderSettings = (body: {
  poRequiresApproval: boolean;
  poNumberFormat: string;
}): Promise<PatientsApiResult<PoSettings>> =>
  patientsApi<PoSettings>(R.settings, { method: 'PUT', body });
