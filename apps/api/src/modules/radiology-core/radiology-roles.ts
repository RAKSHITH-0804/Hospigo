import { RADIOLOGY_PERMISSION as P } from './radiology.config';

/**
 * Starting sets for the Radiology module. They are only ticked-box lists a SuperAdmin can start a role from;
 * no code ever checks a role name, only the permission codes. Super Admin and Admin do not need a set: they
 * receive every Radiology code automatically, EXCEPT radiology.report.replace (the radiologist only), see
 * system-roles.ts.
 */
export const TECHNICIAN_PERMISSIONS: readonly string[] = [
  P.worklistRead,
  P.scanPerform,
  P.stockRead,
  P.dashboardRead,
];

export const RADIOLOGIST_PERMISSIONS: readonly string[] = [
  P.worklistRead,
  P.reportUpload,
  P.reportReplace,
  P.reportRead,
  P.reportShare,
  P.dashboardRead,
];

/** The reception desk of Radiology: sees the scans the doctors ordered, bills them and takes the payment. */
export const RADIOLOGY_COUNTER_PERMISSIONS: readonly string[] = [
  P.dashboardRead,
  P.ordersRead,
  P.billsCollect,
  P.billsRead,
];

/** Everything a Radiology Admin needs except replacing a report (that stays with the radiologist). */
export const RADIOLOGY_ADMIN_PERMISSIONS: readonly string[] = [
  P.dashboardRead,
  P.ordersRead,
  P.billsRead,
  P.worklistRead,
  P.reportRead,
  P.reportShare,
  P.stockRead,
  P.stockAdjust,
  P.catalogueRead,
  P.catalogueWrite,
  P.import,
  P.settingsWrite,
  P.reportsRead,
];

export const RADIOLOGY_ROLE_TEMPLATES: ReadonlyArray<{
  key: string;
  name: string;
  description: string;
  permissions: readonly string[];
}> = [
  {
    key: 'RADIOLOGIST',
    name: 'Radiologist',
    description:
      'Sees the paid scans, writes and uploads the report, replaces it with a new version and sends it',
    permissions: RADIOLOGIST_PERMISSIONS,
  },
  {
    key: 'RADIOLOGY_TECHNICIAN',
    name: 'Radiology Technician',
    description: 'Does the scan: records the contrast consent and the contrast and film used',
    permissions: TECHNICIAN_PERMISSIONS,
  },
  {
    key: 'RADIOLOGY_COUNTER',
    name: 'Radiology Counter',
    description:
      'Bills the scans the doctors ordered and takes the payment (needs the OPD collect permission too)',
    permissions: RADIOLOGY_COUNTER_PERMISSIONS,
  },
  {
    key: 'RADIOLOGY_ADMIN',
    name: 'Radiology Admin',
    description:
      'Manages the scans and prices, contrast and film counts and settings, and sees the Radiology totals',
    permissions: RADIOLOGY_ADMIN_PERMISSIONS,
  },
];
