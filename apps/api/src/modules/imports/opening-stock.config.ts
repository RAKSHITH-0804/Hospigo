import { PHARMACY_PERMISSION } from '../pharmacy-stock/pharmacy-stock.config';
/** Pharmacy P1c(b): opening stock import. No screen text here (the web has its own copy file). */

export const OPENING_STOCK_CONFIG = {
  /** Rows in one file. The stock engine takes 200 lines per receipt, so a file is posted in chunks of 200. */
  maxRows: 2000,
  chunkSize: 200,
  listPageSize: 25,
  /** longest file name, row text and medicine code that are kept */
  fileNameMax: 200,
  cellTextMax: 200,
  codeMax: 60,
  rowsPageSize: 50,
  rowsMaxPageSize: 200,
  referenceType: 'OPENING_IMPORT',
  undoReferenceType: 'OPENING_IMPORT_UNDO',
  /** The supplier every opening receipt is booked to (made once per hospital when first needed). */
  supplierCode: 'OPENING-STOCK',
  supplierName: 'Opening stock',
  receiptNote: 'Opening stock import',
  undoReason: 'Opening stock import undone',
  invoicePrefix: 'OPEN',
} as const;

export const OPENING_STOCK_PERMISSIONS = {
  /** template, upload, preview, list, errors file */
  prepare: PHARMACY_PERMISSION.stockReceive,
  /** approve (post) and undo: a whole-branch stock change, so its own code (not the everyday stock.adjust) */
  post: PHARMACY_PERMISSION.stockImport,
} as const;

export const OPENING_STOCK_AUDIT = {
  post: { action: 'PHARMACY_OPENING_IMPORT_POST', entityType: 'pharmacy_opening_imports' },
  undo: { action: 'PHARMACY_OPENING_IMPORT_UNDO', entityType: 'pharmacy_opening_imports' },
} as const;

export const OPENING_STOCK_COLUMNS = [
  { key: 'code', header: 'Medicine code', aliases: ['medicinecode', 'code', 'medicine'] },
  { key: 'batch', header: 'Batch number', aliases: ['batchnumber', 'batchno', 'batch', 'lot'] },
  { key: 'expiry', header: 'Expiry date', aliases: ['expirydate', 'expiry', 'exp'] },
  { key: 'quantity', header: 'Quantity', aliases: ['quantity', 'qty'] },
  { key: 'unit', header: 'Unit', aliases: ['unit', 'enteredunit'] },
  {
    key: 'cost',
    header: 'Cost price per unit (Rs)',
    aliases: ['costpriceperunitrs', 'costpriceperunit', 'costperunit', 'costprice', 'cost'],
  },
  {
    key: 'mrp',
    header: 'MRP per pack (Rs)',
    aliases: ['mrpperpackrs', 'mrpperpack', 'mrp'],
  },
] as const;
export type OpeningColumnKey = (typeof OPENING_STOCK_COLUMNS)[number]['key'];
export const OPENING_REQUIRED: readonly OpeningColumnKey[] = [
  'code',
  'batch',
  'expiry',
  'quantity',
  'cost',
  'mrp',
];

/** The reason codes of a row, in words for the errors-only Excel file (the screen has its own copy). */
export const OPENING_ROW_MESSAGES: Record<string, string> = {
  CODE_REQUIRED: 'Medicine code is empty',
  MEDICINE_NOT_FOUND: 'No medicine with this code in the medicine list',
  MEDICINE_INACTIVE: 'This medicine is switched off',
  MEDICINE_OFF_FOR_BRANCH: 'This medicine is switched off for this branch',
  BATCH_NUMBER_INVALID: 'Batch number is empty or has characters that are not allowed',
  EXPIRY_INVALID: 'Expiry date is not a valid date (use YYYY-MM-DD or MM/YYYY)',
  EXPIRED: 'Expired: remove from the sheet and dispose of it',
  QUANTITY_INVALID: 'Quantity must be a whole number of 1 or more',
  UNIT_INVALID: 'Unit must be BOX, PACK or UNIT (empty means PACK)',
  ENTRY_UNIT_NOT_AVAILABLE: 'This medicine has no box level, use PACK or UNIT',
  COST_INVALID: 'Cost price must be a number with at most two decimals',
  MRP_INVALID: 'MRP must be a number of 0.01 or more with at most two decimals',
  LINE_TOO_LARGE: 'The quantity or the price of this row is too large',
  DUPLICATE_BATCH_IN_FILE: 'The same medicine and batch number appears twice in the file',
  EXPIRY_MISMATCH: 'This batch number already exists in stock with a different expiry date',
  MRP_MISMATCH: 'This batch number already exists in stock with a different MRP',
  PACK_STRUCTURE_CHANGED:
    'The pack structure of this medicine changed after the batch was received',
  FORMULA_NOT_ALLOWED: 'A formula or an error value is not allowed, type the value',
};
