/** One place for the codes the Radiology API and its tests share. No UI text here (the web has its own copy file). */

/** The module code in the Modules matrix (HQ switches it on per hospital and branch). */
export const RADIOLOGY_MODULE_CODE = 'RADIOLOGY';

/** Every Radiology permission code starts with this. */
export const RADIOLOGY_PERMISSION_PREFIX = 'radiology.';

/** Every Radiology permission code, once. The reference catalog (prisma seed) lists the same codes with their words. */
export const RADIOLOGY_PERMISSION = {
  dashboardRead: 'radiology.dashboard.read',
  ordersRead: 'radiology.orders.read',
  ordersCreate: 'radiology.orders.create',
  billsCollect: 'radiology.bills.collect',
  billsRead: 'radiology.bills.read',
  worklistRead: 'radiology.worklist.read',
  scanPerform: 'radiology.scan.perform',
  reportUpload: 'radiology.report.upload',
  reportReplace: 'radiology.report.replace',
  reportVersion: 'radiology.report.version',
  statusRead: 'radiology.status.read',
  reportRead: 'radiology.report.read',
  reportShare: 'radiology.report.share',
  stockRead: 'radiology.stock.read',
  stockAdjust: 'radiology.stock.adjust',
  catalogueRead: 'radiology.catalogue.read',
  catalogueWrite: 'radiology.catalogue.write',
  import: 'radiology.import',
  settingsWrite: 'radiology.settings.write',
  reportsRead: 'radiology.reports.read',
} as const;

/**
 * Any of these opens the Radiology home (each block of the answer is still checked on its own). `report.read` is NOT here: a
 * doctor holds it only to read the report of their own patient's scan on the visit page (no dashboard, no menu).
 */
export const RADIOLOGY_HOME_PERMISSIONS: readonly string[] = [
  RADIOLOGY_PERMISSION.dashboardRead,
  RADIOLOGY_PERMISSION.ordersRead,
  RADIOLOGY_PERMISSION.billsRead,
  RADIOLOGY_PERMISSION.worklistRead,
  RADIOLOGY_PERMISSION.stockRead,
  RADIOLOGY_PERMISSION.catalogueRead,
];

/**
 * The kinds of scan. The API is the one place that knows the list; Indigo (HQ) switches kinds on per
 * hospital, and the hospital admin adds scans inside the kinds that are on. The web only adds the words.
 */
export const RADIOLOGY_MODALITY_CODES = [
  'XRAY',
  'USG',
  'CT',
  'MRI',
  'MAMMOGRAPHY',
  'DEXA',
  'FLUOROSCOPY',
  'OTHER',
] as const;
export type RadiologyModalityCode = (typeof RADIOLOGY_MODALITY_CODES)[number];

export const CONSUMABLE_KINDS = ['CONTRAST', 'FILM', 'OTHER'] as const;
export type ConsumableKind = (typeof CONSUMABLE_KINDS)[number];

/** Why a count moved. USAGE is written by the technician's scan screen (a later step); the others by stock screens. */
export const CONSUMABLE_MOVE_TYPES = ['OPENING', 'RECEIPT', 'USAGE', 'ADJUSTMENT'] as const;
export type ConsumableMoveType = (typeof CONSUMABLE_MOVE_TYPES)[number];

export const RADIOLOGY_CONFIG = {
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  codePattern: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
  codeMax: 40,
  nameMax: 150,
  noteMax: 300,
  unitMax: 20,
  reasonMax: 300,
  searchMaxLength: 60,
  listDefaultPageSize: 25,
  listMaxPageSize: 100,
  /** The most a count, a low-stock level or one adjustment may hold (guards against typing mistakes). */
  quantityMax: 1_000_000,
  /** The doctor's scan search. */
  scanSearchDefaultLimit: 20,
  scanSearchMaxLimit: 50,
  /** Longest "scans to bill" list one screen gets (visits). */
  pendingMaxVisits: 100,
  /** The most scans one hospital catalogue may hold in one list call. */
  scanListMax: 100,
  /** The most contrast and film items one branch may hold when the low ones are looked for. */
  consumableScanMax: 1000,
  /** Contrast and film lines on one scan, and the most of one item a single scan may use. */
  usageLinesMax: 10,
  usageQuantityMax: 1000,
  /** Price: whole rupees in paise, never negative; an upper guard against a mistyped zero. */
  priceMaxPaise: 100_000_000,
} as const;

/** Audit actions of the Radiology module. The trail keeps ids and field names, never what was typed. */
/** The most scans one reception order may carry. */
export const RADIOLOGY_RECEPTION_MAX_SCANS = 30;

export const RADIOLOGY_AUDIT = {
  modalitiesChange: 'RADIOLOGY_MODALITIES_CHANGE',
  scanCreate: 'RADIOLOGY_SCAN_CREATE',
  scanUpdate: 'RADIOLOGY_SCAN_UPDATE',
  consumableCreate: 'RADIOLOGY_CONSUMABLE_CREATE',
  consumableUpdate: 'RADIOLOGY_CONSUMABLE_UPDATE',
  consumableAdjust: 'RADIOLOGY_CONSUMABLE_ADJUST',
  studyCreate: 'RADIOLOGY_STUDY_CREATE',
  receptionOrder: 'RADIOLOGY_RECEPTION_ORDER',
  reportReviewCreate: 'RADIOLOGY_REPORT_REVIEW_CREATE',
  billPrint: 'RADIOLOGY_BILL_PRINT',
  consentRecord: 'RADIOLOGY_CONSENT_RECORD',
  studyStart: 'RADIOLOGY_STUDY_START',
  studyComplete: 'RADIOLOGY_STUDY_COMPLETE',
  reportUpload: 'RADIOLOGY_REPORT_UPLOAD',
  reportReplace: 'RADIOLOGY_REPORT_REPLACE',
  reportView: 'RADIOLOGY_REPORT_VIEW',
  reportShare: 'RADIOLOGY_REPORT_SHARE',
  settingsChange: 'RADIOLOGY_SETTINGS_CHANGE',
} as const;

/** The steps of a scan, in order. The database also refuses going back (radiology_studies_guard). */
/** NOT_DONE: an inpatient order's scan that will not be done (final, and on no list of work). */
export const STUDY_STATUSES = ['BILLED', 'IN_PROGRESS', 'DONE', 'REPORTED', 'NOT_DONE'] as const;
export type StudyStatus = (typeof STUDY_STATUSES)[number];

/**
 * The report file rules. A report is a Word (.docx) or PDF file. The real type is read from the bytes, never from the file
 * name or the type the browser says; .doc and .docm are refused. The limits are constants here (not environment values).
 */
export const REPORT_LIMITS = {
  /** The biggest report file (10 MB). */
  maxBytes: 10 * 1024 * 1024,
  /** A .docx is a zip: the most parts, and the most it may unpack to, so a small file cannot hide a huge one. */
  maxZipEntries: 200,
  maxUnzippedBytes: 50 * 1024 * 1024,
  /** The longest file name kept (only to show it back; the stored file has its own key). */
  filenameMax: 150,
  /** A PDF must end with its end-of-file marker within this many bytes of the end. */
  pdfTailBytes: 2048,
} as const;

export const REPORT_FORMATS = {
  PDF: { contentType: 'application/pdf', extension: 'pdf', inline: true },
  DOCX: {
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extension: 'docx',
    inline: false,
  },
} as const;
export type ReportFormat = keyof typeof REPORT_FORMATS;

/** Sending the report to the patient (R6). Only the dev driver exists; no phone number is kept with the record. */
export const REPORT_SHARE = {
  channel: 'WHATSAPP',
  /** The same report is not sent again to the same patient within this many seconds (stops a double click and a flood). */
  cooldownSeconds: 60,
  /** What a send can end as. The NOT_SENT ones are written down for an automatic send that could not go. */
  statuses: ['SENT', 'FAILED', 'NOT_SENT_NO_PHONE', 'NOT_SENT_NO_SENDER'],
} as const;
export type ReportShareStatus = (typeof REPORT_SHARE.statuses)[number];

/**
 * The typed report (the radiologist types Findings and Impression in the website). The limits match the database
 * checks of radiology_reports. The text is kept as typed (line breaks kept, no markup).
 */
export const TYPED_REPORT = {
  findingsMax: 20_000,
  impressionMax: 5_000,
  /** The typed report is served as a PDF made on the server; this is its name and type. */
  contentType: 'application/pdf',
  extension: 'pdf',
} as const;

/**
 * Rate limits of the Radiology routes that cost the most, per person and per minute. Each can be changed with the
 * environment key named next to it (a number).
 */
export const RADIOLOGY_RATE_LIMITS = {
  windowMs: 60_000,
  upload: { perMinute: 20, env: 'RADIOLOGY_RATE_LIMIT_UPLOAD_PER_MIN' },
  share: { perMinute: 20, env: 'RADIOLOGY_RATE_LIMIT_SHARE_PER_MIN' },
  export: { perMinute: 20, env: 'RADIOLOGY_RATE_LIMIT_EXPORT_PER_MIN' },
} as const;
export type RadiologyRateKind = keyof Omit<typeof RADIOLOGY_RATE_LIMITS, 'windowMs'>;

/** The admin summary (R7): the longest range one call may cover, and the most scan kinds / lines it returns. */
export const RADIOLOGY_REPORT_LIMITS = {
  maxRangeDays: 366,
  defaultRangeDays: 30,
  lowStockMax: 100,
} as const;
