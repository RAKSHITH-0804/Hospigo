/** One place for the codes the Pharmacy API and its tests share. */

/** The module code in the Modules matrix (HQ switches it on per hospital and branch). */
export const PHARMACY_MODULE_CODE = 'PHARMACY';

/** Every Pharmacy permission code starts with this. */
export const PHARMACY_PERMISSION_PREFIX = 'pharmacy.';

/** The code the health route needs (any stock-using Pharmacy role holds it). */
/** Every Pharmacy permission code, once. Code and configs use these names; the reference catalog (prisma seed) lists the same codes with their words. */
export const PHARMACY_PERMISSION = {
  inboxRead: 'pharmacy.inbox.read',
  dispenseWrite: 'pharmacy.dispense.write',
  salesWrite: 'pharmacy.sales.write',
  customersRead: 'pharmacy.customers.read',
  prescriptionsPrint: 'pharmacy.prescriptions.print',
  stockRead: 'pharmacy.stock.read',
  stockReceive: 'pharmacy.stock.receive',
  stockAdjust: 'pharmacy.stock.adjust',
  stockWriteoff: 'pharmacy.stock.writeoff',
  stockAudit: 'pharmacy.stock.audit',
  stockCheck: 'pharmacy.stock.check',
  stockImport: 'pharmacy.stock.import',
  mastersRead: 'pharmacy.masters.read',
  mastersWrite: 'pharmacy.masters.write',
  returnsApprove: 'pharmacy.returns.approve',
  reportsRead: 'pharmacy.reports.read',
  settingsWrite: 'pharmacy.settings.write',
  salesRead: 'pharmacy.sales.read',
  salesPriceChange: 'pharmacy.sales.pricechange',
  salesDiscount: 'pharmacy.sales.discount',
  offersApply: 'pharmacy.offers.apply',
  offersManage: 'pharmacy.offers.manage',
  creditSell: 'pharmacy.credit.sell',
  creditSettle: 'pharmacy.credit.settle',
  customersWrite: 'pharmacy.customers.write',
  returnsCreate: 'pharmacy.returns.create',
  shiftUse: 'pharmacy.shift.use',
  shiftReview: 'pharmacy.shift.review',
  registerRead: 'pharmacy.register.read',
  departmentSupply: 'pharmacy.department.supply',
} as const;

export const PHARMACY_HEALTH_PERMISSION = PHARMACY_PERMISSION.stockRead;

/** Time a long Pharmacy transaction (a receipt, a posting, an audit) may take before it is stopped, in milliseconds. */
export const PHARMACY_JOB_TIMEOUT_MS = { standard: 60_000, import: 120_000 } as const;

/**
 * Rate limits of the Pharmacy routes, per person (the user of the token) and per minute. A write is any POST, PUT or PATCH;
 * an upload is a file sent in; an export is an Excel file built for download. Reading lists is not limited here. Each
 * limit can be changed with the environment key named next to it (a number).
 */
export const PHARMACY_RATE_LIMITS = {
  windowMs: 60_000,
  write: { perMinute: 120, env: 'PHARMACY_RATE_LIMIT_WRITE_PER_MIN' },
  upload: { perMinute: 10, env: 'PHARMACY_RATE_LIMIT_UPLOAD_PER_MIN' },
  export: { perMinute: 20, env: 'PHARMACY_RATE_LIMIT_EXPORT_PER_MIN' },
} as const;
export type PharmacyRateKind = 'write' | 'upload' | 'export';
