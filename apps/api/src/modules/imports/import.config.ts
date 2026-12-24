import { PHARMACY_MODULE_CODE, PHARMACY_PERMISSION } from '../pharmacy-stock/pharmacy-stock.config';
import { RADIOLOGY_MODULE_CODE, RADIOLOGY_PERMISSION } from '../radiology-core/radiology.config';
/** Step 8b, part C: Excel upload of the masters. No UI text here (the web has its own copy file). */

export const IMPORT_TYPE_CODES = [
  'TESTS',
  'DOCTOR_FEES',
  'MEDICINES',
  'SUPPLIERS',
  'RADIOLOGY_SCANS',
  'STAFF',
] as const;
export type ImportTypeCode = (typeof IMPORT_TYPE_CODES)[number];

/**
 * The only lists Indigo (HQ) may upload FOR a hospital: MASTER data (what the hospital sells and who works there).
 * Never patients, visits, bills, stock or anything clinical. An explicit allow-list: a new list is HQ-closed until it
 * is added here on purpose.
 */
export const IMPORT_HQ_TYPES: readonly ImportTypeCode[] = [
  'TESTS',
  'DOCTOR_FEES',
  'MEDICINES',
  'SUPPLIERS',
  'RADIOLOGY_SCANS',
  'STAFF',
];

/** Lists only Indigo (HQ) may upload: a hospital's own upload screen never offers them. */
export const IMPORT_HQ_ONLY_TYPES: readonly ImportTypeCode[] = ['STAFF'];

/** Names kept in the catalog (import_types); the screen shows its own words. */
export const IMPORT_TYPE_NAMES: Record<ImportTypeCode, string> = {
  TESTS: 'Tests and prices',
  DOCTOR_FEES: 'Doctor fees',
  MEDICINES: 'Medicines',
  SUPPLIERS: 'Suppliers',
  RADIOLOGY_SCANS: 'Radiology scans and prices',
  STAFF: 'Staff and doctors',
};

/** Permission that changes prices: needed on top of opd.masters.write for these types. */
export const IMPORT_PRICE_TYPES: readonly ImportTypeCode[] = ['TESTS', 'DOCTOR_FEES'];

/** The scan list belongs to Radiology: radiology.import opens it (prices included), opd.masters.write does NOT. */
export const IMPORT_RADIOLOGY_TYPES: readonly ImportTypeCode[] = ['RADIOLOGY_SCANS'];

/**
 * Who may use the upload routes. Every type needs opd.masters.write, EXCEPT MEDICINES, which Pharmacy staff
 * (pharmacy.masters.write) may upload too. The route lets either through; ImportsService decides per type.
 */
export const IMPORT_ROUTE_PERMISSIONS = [
  { code: 'opd.masters.write', module: 'OPD' },
  { code: PHARMACY_PERMISSION.mastersWrite, module: PHARMACY_MODULE_CODE },
  { code: RADIOLOGY_PERMISSION.import, module: RADIOLOGY_MODULE_CODE },
] as const;
export const IMPORT_PHARMACY_TYPES: readonly ImportTypeCode[] = ['MEDICINES', 'SUPPLIERS'];
/** Lists that belong to Pharmacy alone: opd.masters.write does NOT open them, pharmacy.masters.write does. */
export const IMPORT_PHARMACY_ONLY_TYPES: readonly ImportTypeCode[] = ['SUPPLIERS'];

export const IMPORT_TEMPLATE_VERSION = 'v1';

export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const IMPORT_LIMITS = {
  /** The file, as sent (compressed). */
  maxBytes: 2 * 1024 * 1024,
  maxRows: 5000,
  maxColumns: 30,
  /** What the file may unpack to (a zip can claim far more than it holds). */
  maxUnzippedBytes: 25 * 1024 * 1024,
  maxZipEntries: 100,
  codeMax: 40,
  nameMax: 150,
  compositionMax: 300,
  formMax: 60,
  /** Longest text of any cell that is read at all. */
  cellMax: 400,
  codePattern: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
  listDefaultPageSize: 25,
  listMaxPageSize: 100,
  rowsDefaultPageSize: 50,
  /** A batch stuck in a background run for longer than this may be run again. */
  staleRunMs: 10 * 60 * 1000,
  /** The longest a read or a save of a whole file may take (the usual limit is a few seconds). */
  transactionMs: 120_000,
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
} as const;

export type ColumnDef = {
  key: string;
  /** The words in the first row of the template. */
  header: string;
  /** Other spellings of the heading that are accepted (lower case, letters and digits only). */
  aliases: readonly string[];
  required: boolean;
  /** A value for the sample row of the template. */
  example: string | number;
};

export const IMPORT_COLUMNS: Record<ImportTypeCode, readonly ColumnDef[]> = {
  TESTS: [
    { key: 'code', header: 'Code', aliases: ['code', 'testcode'], required: true, example: 'CBC' },
    {
      key: 'name',
      header: 'Name',
      aliases: ['name', 'testname'],
      required: true,
      example: 'Complete blood count',
    },
    {
      key: 'price',
      header: 'Price',
      aliases: ['price', 'pricerupees', 'amount', 'rate'],
      required: true,
      example: 350,
    },
    {
      key: 'startDate',
      header: 'Start date',
      aliases: ['startdate', 'effectivedate', 'effectivefrom', 'date'],
      required: false,
      example: '',
    },
    {
      key: 'active',
      header: 'Active',
      aliases: ['active', 'status'],
      required: false,
      example: 'Yes',
    },
    // Phase 3: both are optional, so older files without them still work (a new test is LAB).
    {
      key: 'category',
      header: 'Category',
      aliases: ['category', 'testcategory'],
      required: false,
      example: 'Lab',
    },
    {
      key: 'modality',
      header: 'Modality',
      aliases: ['modality', 'scantype'],
      required: false,
      example: '',
    },
  ],
  DOCTOR_FEES: [
    {
      key: 'doctorCode',
      header: 'Doctor code',
      aliases: ['doctorcode', 'doctor', 'code'],
      required: true,
      example: 'DR001',
    },
    {
      key: 'visitType',
      header: 'Visit type',
      aliases: ['visittype', 'type', 'visit'],
      required: true,
      example: 'NEW',
    },
    {
      key: 'amount',
      header: 'Fee',
      aliases: ['fee', 'amount', 'price', 'feerupees'],
      required: true,
      example: 500,
    },
    {
      key: 'startDate',
      header: 'Start date',
      aliases: ['startdate', 'effectivedate', 'effectivefrom', 'date'],
      required: false,
      example: '',
    },
    {
      // Step 9: blank = the doctor's hospital-wide fee; a branch code = the fee in that branch only.
      key: 'branchCode',
      header: 'Branch code',
      aliases: ['branchcode', 'branch'],
      required: false,
      example: '',
    },
  ],
  MEDICINES: [
    {
      key: 'code',
      header: 'Code',
      aliases: ['code', 'medicinecode', 'itemcode', 'productcode', 'drugcode', 'sku'],
      required: true,
      example: 'PCM500',
    },
    {
      key: 'name',
      header: 'Name',
      aliases: [
        'name',
        'medicinename',
        'itemname',
        'productname',
        'drugname',
        'item',
        'product',
        'description',
      ],
      required: true,
      example: 'Paracetamol 500 mg',
    },
    {
      key: 'composition',
      header: 'Composition',
      aliases: ['composition', 'generic', 'genericname', 'salt', 'contents'],
      required: false,
      example: 'Paracetamol',
    },
    {
      key: 'form',
      header: 'Form',
      aliases: ['form', 'dosageform', 'dosage', 'type'],
      required: false,
      example: 'Tablet',
    },
    {
      key: 'active',
      header: 'Active',
      aliases: ['active', 'status'],
      required: false,
      example: 'Yes',
    },
    // Pharmacy P1-1: all optional, so older files without them still work. A blank cell on an existing
    // medicine leaves that field unchanged.
    {
      key: 'strength',
      header: 'Strength',
      aliases: ['strength'],
      required: false,
      example: '500 mg',
    },
    { key: 'unit', header: 'Unit', aliases: ['unit', 'uom'], required: false, example: 'TABLET' },
    {
      key: 'unitsPerPack',
      header: 'Units per pack',
      aliases: [
        'unitsperpack',
        'packsize',
        'pack',
        'packqty',
        'qtyperpack',
        'packing',
        'tabsperstrip',
        'stripsize',
      ],
      required: false,
      example: 10,
    },
    {
      key: 'manufacturer',
      header: 'Manufacturer',
      aliases: ['manufacturer', 'manufacturername', 'company', 'mfr', 'mfg', 'mfrname', 'brand'],
      required: false,
      example: 'Generic Pharma',
    },
    {
      key: 'schedule',
      header: 'Schedule',
      aliases: ['schedule', 'drugschedule', 'sch'],
      required: false,
      example: 'NONE',
    },
    {
      key: 'hsnCode',
      header: 'HSN code',
      aliases: ['hsncode', 'hsn', 'hsnsac'],
      required: false,
      example: '3004',
    },
    {
      key: 'reorderLevel',
      header: 'Reorder level',
      aliases: ['reorderlevel', 'reorder', 'reorderqty', 'minstock', 'minqty'],
      required: false,
      example: 50,
    },
    {
      key: 'packsPerBox',
      header: 'Packs per box',
      aliases: ['packsperbox', 'boxsize', 'perbox'],
      required: false,
      example: 10,
    },
    {
      key: 'packUnit',
      header: 'Pack unit',
      aliases: ['packunit', 'packname'],
      required: false,
      example: 'STRIP',
    },
    {
      key: 'canBeSoldLoose',
      header: 'Sold loose',
      aliases: ['soldloose', 'loose', 'canbesoldloose'],
      required: false,
      example: 'Yes',
    },
    {
      key: 'gstRatePercent',
      header: 'GST %',
      aliases: ['gst', 'gstpercent', 'gstrate', 'gstrate%', 'tax', 'taxpercent'],
      required: false,
      example: 12,
    },
    {
      key: 'expiryStopMonths',
      header: 'Expiry stop months',
      aliases: ['expirystopmonths', 'expirystop', 'stopmonths'],
      required: false,
      example: 3,
    },
  ],
  // Pharmacy P1-2. Every optional column: a blank cell on an existing supplier leaves that detail as it is.
  RADIOLOGY_SCANS: [
    {
      key: 'code',
      header: 'Code',
      aliases: ['code', 'scancode'],
      required: true,
      example: 'XR-CHEST',
    },
    {
      key: 'name',
      header: 'Name',
      aliases: ['name', 'scanname'],
      required: true,
      example: 'X-ray chest PA view',
    },
    {
      key: 'modality',
      header: 'Modality',
      aliases: ['modality', 'scantype', 'kind'],
      required: true,
      example: 'XRAY',
    },
    {
      key: 'price',
      header: 'Price',
      aliases: ['price', 'pricerupees', 'amount', 'rate'],
      required: true,
      example: 400,
    },
    {
      key: 'startDate',
      header: 'Start date',
      aliases: ['startdate', 'effectivedate', 'effectivefrom', 'date'],
      required: false,
      example: '',
    },
    {
      key: 'contrast',
      header: 'Contrast possible',
      aliases: ['contrast', 'contrastpossible'],
      required: false,
      example: 'No',
    },
    {
      key: 'preparationNote',
      header: 'Preparation note',
      aliases: ['preparationnote', 'preparation', 'note'],
      required: false,
      example: '',
    },
    {
      key: 'active',
      header: 'Active',
      aliases: ['active', 'status'],
      required: false,
      example: 'Yes',
    },
  ],
  STAFF: [
    {
      key: 'name',
      header: 'Name',
      aliases: ['name', 'fullname', 'staffname'],
      required: true,
      example: 'Kavya Shenoy',
    },
    {
      key: 'email',
      header: 'Email',
      aliases: ['email', 'emailaddress', 'loginemail'],
      required: true,
      example: 'kavya.shenoy@hospital.example.org',
    },
    {
      key: 'phone',
      header: 'Phone',
      aliases: ['phone', 'mobile'],
      required: false,
      example: '+91 98450 12345',
    },
    {
      key: 'role',
      header: 'Role',
      aliases: ['role', 'rolecode', 'rolename'],
      required: true,
      example: 'Receptionist',
    },
    {
      key: 'branches',
      header: 'Branch codes',
      aliases: ['branches', 'branchcodes', 'branch', 'branchcode'],
      required: true,
      example: 'MAIN',
    },
  ],
  SUPPLIERS: [
    {
      key: 'code',
      header: 'Code',
      aliases: ['code', 'suppliercode'],
      required: true,
      example: 'SUP001',
    },
    {
      key: 'name',
      header: 'Name',
      aliases: ['name', 'suppliername'],
      required: true,
      example: 'Acme Pharma Distributors',
    },
    {
      key: 'contactPerson',
      header: 'Contact person',
      aliases: ['contactperson', 'contact'],
      required: false,
      example: 'R. Kumar',
    },
    {
      key: 'phone',
      header: 'Phone',
      aliases: ['phone', 'mobile'],
      required: false,
      example: '+91 98765 43210',
    },
    {
      key: 'email',
      header: 'Email',
      aliases: ['email'],
      required: false,
      example: 'orders@acme.example',
    },
    {
      key: 'address',
      header: 'Address',
      aliases: ['address'],
      required: false,
      example: '12 Market Road',
    },
    { key: 'gstin', header: 'GSTIN', aliases: ['gstin', 'gst'], required: false, example: '' },
    {
      key: 'drugLicenceNo',
      header: 'Drug licence no',
      aliases: ['druglicenceno', 'druglicence', 'licence', 'dlno'],
      required: false,
      example: '',
    },
    {
      key: 'active',
      header: 'Active',
      aliases: ['active', 'status'],
      required: false,
      example: 'Yes',
    },
  ],
};

/** Plain-words lines on the How to fill sheet of a template (the importer follows exactly these rules). */
export const IMPORT_HELP_LINES = {
  dataSheet: 'The Data sheet holds the headings only. Type your rows under them.',
  example: 'An example row (do not copy it unless it is a real row of yours):',
  startDate:
    'Start date: an Excel date, or text as yyyy-mm-dd (2026-12-25), or as dd/mm/yyyy with the day first (25/12/2026). Leave it empty to start from today.',
  modality:
    'Modality applies only when Category is Radiology. For a lab test leave Modality empty.',
  active:
    'Active: Yes or No. A blank Active cell leaves an existing row as it is; a new row with a blank Active cell is active.',
} as const;

/** A second sample row, so the template shows both visit types of a doctor. */
export const IMPORT_SAMPLE_ROWS: Record<
  ImportTypeCode,
  ReadonlyArray<Record<string, string | number>>
> = {
  TESTS: [{ code: 'CBC', name: 'Complete blood count', price: 350, startDate: '', active: 'Yes' }],
  DOCTOR_FEES: [
    { doctorCode: 'DR001', visitType: 'NEW', amount: 500, startDate: '', branchCode: '' },
    { doctorCode: 'DR001', visitType: 'FOLLOW_UP', amount: 300, startDate: '', branchCode: '' },
  ],
  MEDICINES: [
    {
      code: 'PCM500',
      name: 'Paracetamol 500 mg',
      composition: 'Paracetamol',
      form: 'Tablet',
      active: 'Yes',
      strength: '500 mg',
      unit: 'TABLET',
      unitsPerPack: 10,
      manufacturer: 'Generic Pharma',
      schedule: 'NONE',
      hsnCode: '3004',
      reorderLevel: 50,
      packsPerBox: 10,
      packUnit: 'STRIP',
      canBeSoldLoose: 'Yes',
      gstRatePercent: 12,
      expiryStopMonths: 3,
    },
  ],
  RADIOLOGY_SCANS: [
    {
      code: 'XR-CHEST',
      name: 'X-ray chest PA view',
      modality: 'XRAY',
      price: 400,
      startDate: '',
      contrast: 'No',
      preparationNote: '',
      active: 'Yes',
    },
  ],
  STAFF: [
    {
      name: 'Kavya Shenoy',
      email: 'kavya.shenoy@hospital.example.org',
      phone: '+91 98450 12345',
      role: 'Receptionist',
      branches: 'MAIN',
    },
  ],
  SUPPLIERS: [
    {
      code: 'SUP001',
      name: 'Acme Pharma Distributors',
      contactPerson: 'R. Kumar',
      phone: '+91 98765 43210',
      email: 'orders@acme.example',
      address: '12 Market Road',
      gstin: '',
      drugLicenceNo: '',
      active: 'Yes',
    },
  ],
};

export function isImportType(value: string): value is ImportTypeCode {
  return (IMPORT_TYPE_CODES as readonly string[]).includes(value);
}

/** Audit action of a posted batch (counts only). */
export const IMPORT_AUDIT = { applied: 'IMPORT_BATCH_APPLY' } as const;
