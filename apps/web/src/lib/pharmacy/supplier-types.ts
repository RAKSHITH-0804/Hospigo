/** Pharmacy supplier master (P1-2): the shapes of the API answers and the route paths. */

export const API_PHARMACY_SUPPLIERS = '/pharmacy/suppliers';

export const PHARMACY_SUPPLIER_ROUTES = {
  list: '/api/staff/pharmacy/suppliers',
  export: '/api/staff/pharmacy/suppliers/export',
} as const;

export type SupplierRow = {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  drugLicenceNo: string | null;
  active: boolean;
};

export type SuppliersResponse = {
  items: SupplierRow[];
  total: number;
  page: number;
  pageSize: number;
};

/** The fields the Add and Edit dialogs send (`code` only when adding). */
export type SupplierInput = {
  code?: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  drugLicenceNo: string | null;
  active: boolean;
};

export type SupplierActiveFilter = '' | 'true' | 'false';
