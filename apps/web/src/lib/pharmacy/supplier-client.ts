import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  PHARMACY_SUPPLIER_ROUTES,
  type SupplierActiveFilter,
  type SupplierInput,
  type SupplierRow,
  type SuppliersResponse,
} from './supplier-types';

/** Browser calls to the Next route handlers of the Suppliers tab. Tokens never reach the browser. */

export type SuppliersQuery = { q: string; active: SupplierActiveFilter; page: number };

export function listSuppliers(
  query: SuppliersQuery,
): Promise<PatientsApiResult<SuppliersResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.active) params.set('active', query.active);
  if (query.page > 1) params.set('page', String(query.page));
  const text = params.toString();
  return patientsApi<SuppliersResponse>(
    `${PHARMACY_SUPPLIER_ROUTES.list}${text ? `?${text}` : ''}`,
  );
}

export function createSupplier(body: SupplierInput): Promise<PatientsApiResult<SupplierRow>> {
  return patientsApi<SupplierRow>(PHARMACY_SUPPLIER_ROUTES.list, { method: 'POST', body });
}

export function updateSupplier(
  id: string,
  body: Partial<SupplierInput>,
): Promise<PatientsApiResult<SupplierRow>> {
  return patientsApi<SupplierRow>(`${PHARMACY_SUPPLIER_ROUTES.list}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body,
  });
}
