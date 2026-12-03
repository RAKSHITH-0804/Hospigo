/** Pharmacy P1-2: the supplier master. No UI text here (the web has its own copy file). */
export const PHARMACY_SUPPLIERS_CONFIG = {
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  codePattern: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
  codeMax: 40,
  nameMax: 150,
  contactPersonMax: 100,
  phoneMax: 30,
  /** Digits, plus, brackets, dash, dot and space: a phone number as people write it. */
  phonePattern: /^[0-9+()\-. ]{3,30}$/,
  emailMax: 120,
  /** One @, something either side, no spaces: the API does not try to be cleverer than that. */
  emailPattern: /^[^\s@]+@[^\s@]+$/,
  addressMax: 300,
  gstinMax: 20,
  drugLicenceMax: 60,
  listDefaultPageSize: 25,
  listMaxPageSize: 100,
  searchMaxLength: 60,
  /** Rows read per round when the whole list is exported (the export itself has no limit). */
  exportPageSize: 2000,
} as const;

export const PHARMACY_SUPPLIERS_AUDIT = {
  action: 'PHARMACY_SUPPLIER_CHANGE',
  entityType: 'pharmacy_suppliers',
} as const;

/** The columns of the export and of the import template, in this order. */
export const PHARMACY_SUPPLIER_EXPORT_COLUMNS = [
  { key: 'code', header: 'Code' },
  { key: 'name', header: 'Name' },
  { key: 'contactPerson', header: 'Contact person' },
  { key: 'phone', header: 'Phone' },
  { key: 'email', header: 'Email' },
  { key: 'address', header: 'Address' },
  { key: 'gstin', header: 'GSTIN' },
  { key: 'drugLicenceNo', header: 'Drug licence no' },
  { key: 'active', header: 'Active' },
] as const;
