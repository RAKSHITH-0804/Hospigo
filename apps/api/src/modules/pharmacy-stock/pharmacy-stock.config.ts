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
} as const;

export const PHARMACY_HEALTH_PERMISSION = PHARMACY_PERMISSION.stockRead;

/** Time a long Pharmacy transaction (a receipt, a posting, an audit) may take before it is stopped, in milliseconds. */
export const PHARMACY_JOB_TIMEOUT_MS = { standard: 60_000, import: 120_000 } as const;
