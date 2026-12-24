/** Excel upload screen (Step 8b, part C): the shapes of the API answers and the route paths. */

export const API_IMPORTS = '/imports';

export const IMPORT_ROUTES = {
  list: '/api/staff/imports',
  one: '/api/staff/imports',
  template: '/api/staff/imports/templates',
} as const;

export const IMPORT_TYPES = [
  'TESTS',
  'DOCTOR_FEES',
  'MEDICINES',
  'SUPPLIERS',
  'RADIOLOGY_SCANS',
  'STAFF',
] as const;
export type ImportType = (typeof IMPORT_TYPES)[number];
/** The lists Indigo (HQ) may upload for a hospital: master data only (the API has the same allow-list). */
export const HQ_IMPORT_TYPES: readonly ImportType[] = [...IMPORT_TYPES];
/** The lists that change prices (they need the price permission as well). */
export const IMPORT_PRICE_TYPES: readonly ImportType[] = ['TESTS', 'DOCTOR_FEES'];
/** Lists that belong to Pharmacy alone: shown only where a screen asks for them (opd.masters.write does not open them). */
export const IMPORT_PHARMACY_ONLY_TYPES: readonly ImportType[] = ['SUPPLIERS'];
/** The scan list belongs to Radiology: shown only where the Radiology page asks for it. */
export const IMPORT_RADIOLOGY_ONLY_TYPES: readonly ImportType[] = ['RADIOLOGY_SCANS'];
/** The staff list is uploaded by Indigo only: the hospital's own screen never offers it. */
export const IMPORT_HQ_ONLY_TYPES: readonly ImportType[] = ['STAFF'];

/**
 * The lists a person may upload, from their permissions (the API checks every list again): the OPD lists and medicines
 * with opd.masters.write (the price lists also need opd.prices.write), medicines and suppliers with
 * pharmacy.masters.write, the scan list with radiology.import.
 */
export function importTypesFor(permissions: readonly string[] | undefined): ImportType[] {
  const has = (code: string) => permissions?.includes(code) ?? false;
  const opd = has('opd.masters.write');
  const price = opd && has('opd.prices.write');
  const pharmacy = has('pharmacy.masters.write');
  const radiology = has('radiology.import');
  return IMPORT_TYPES.filter((type) => {
    switch (type) {
      case 'TESTS':
      case 'DOCTOR_FEES':
        return price;
      case 'MEDICINES':
        return opd || pharmacy;
      case 'SUPPLIERS':
        return pharmacy;
      case 'RADIOLOGY_SCANS':
        return radiology;
      default:
        return false;
    }
  });
}

export type ImportBatch = {
  id: string;
  type: ImportType;
  status: 'DRAFT' | 'PREVIEWED' | 'APPROVED' | 'POSTED' | 'UNDONE' | 'FAILED';
  runStatus: string | null;
  runStale: boolean;
  fileName: string;
  totalRows: number;
  validRows: number;
  exceptionRows: number;
  unchangedRows: number;
  postedRows: number;
  errorMessage: string | null;
  createdAt: string;
  createdByName: string | null;
  approvedAt: string | null;
  postedAt: string | null;
};

export type ImportListResponse = {
  items: ImportBatch[];
  total: number;
  page: number;
  pageSize: number;
};

export type ImportRow = {
  rowNumber: number;
  matchKey: string;
  status: string;
  action: string | null;
  values: Record<string, string | number | boolean | null>;
  reason: string | null;
  field: string | null;
};

export type ImportRowsResponse = {
  items: ImportRow[];
  total: number;
  page: number;
  pageSize: number;
};

export type ImportAction = 'approve' | 'post' | 'cancel';
