/**
 * Every Radiology permission code, once (the same list as the API keeps in radiology.config.ts). The screens and
 * pages use these names; the API still decides every permission.
 */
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

/** Every Radiology permission code starts with this (the API catalog has the full list). */
export const RADIOLOGY_PERMISSION_PREFIX = 'radiology.';

/**
 * Codes that do NOT open the Radiology section: a doctor holds radiology.report.read only to read the report of their own
 * patient's scan on the visit page, and the reception holds the order, bill and status codes to work from the
 * Investigations page. None of these gives a Radiology menu, work list or dashboard.
 */
export const RADIOLOGY_NOT_A_SECTION: readonly string[] = [
  RADIOLOGY_PERMISSION.reportRead,
  RADIOLOGY_PERMISSION.ordersRead,
  RADIOLOGY_PERMISSION.ordersCreate,
  RADIOLOGY_PERMISSION.billsCollect,
  RADIOLOGY_PERMISSION.billsRead,
  RADIOLOGY_PERMISSION.statusRead,
];

/**
 * True when the person holds permissions and every one of them is a Radiology permission (a radiologist, a technician, a
 * counter person or a Radiology admin). Such a person has no use for the hospital dashboard.
 */
export function isRadiologyOnly(permissions: readonly string[] | undefined): boolean {
  const held = permissions ?? [];
  return held.length > 0 && held.every((p) => p.startsWith(RADIOLOGY_PERMISSION_PREFIX));
}

/** True when the person holds at least one Radiology permission that opens the Radiology section. */
export function hasRadiologyPermission(permissions: readonly string[] | undefined): boolean {
  return (permissions ?? []).some(
    (p) => p.startsWith(RADIOLOGY_PERMISSION_PREFIX) && !RADIOLOGY_NOT_A_SECTION.includes(p),
  );
}
