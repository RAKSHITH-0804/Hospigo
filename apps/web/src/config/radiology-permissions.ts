/**
 * Every Radiology permission code, once (the same list as the API keeps in radiology.config.ts). The screens and
 * pages use these names; the API still decides every permission.
 */
export const RADIOLOGY_PERMISSION = {
  dashboardRead: 'radiology.dashboard.read',
  ordersRead: 'radiology.orders.read',
  billsCollect: 'radiology.bills.collect',
  billsRead: 'radiology.bills.read',
  worklistRead: 'radiology.worklist.read',
  scanPerform: 'radiology.scan.perform',
  reportUpload: 'radiology.report.upload',
  reportReplace: 'radiology.report.replace',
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

/** True when the person holds at least one Radiology permission. */
export function hasRadiologyPermission(permissions: readonly string[] | undefined): boolean {
  return (permissions ?? []).some((p) => p.startsWith(RADIOLOGY_PERMISSION_PREFIX));
}
