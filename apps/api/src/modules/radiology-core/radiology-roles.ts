import { RADIOLOGY_PERMISSION as P } from './radiology.config';

/**
 * Starting sets for the Radiology module. They are only ticked-box lists a SuperAdmin can start a role from;
 * no code ever checks a role name, only the permission codes. Super Admin and Admin do not need a set: they
 * receive every Radiology code automatically, EXCEPT radiology.report.replace (typing and editing a report: the
 * radiologist only), see system-roles.ts.
 */
export const TECHNICIAN_PERMISSIONS: readonly string[] = [
  P.worklistRead,
  P.scanPerform,
  P.stockRead,
  P.dashboardRead,
  // a technician also handles the report file: opens it, uploads the first file, uploads a new version when the
  // radiologist has checked and changed it, prints the copy and sends it. Typing a report stays with the radiologist.
  P.reportRead,
  P.reportUpload,
  P.reportVersion,
  P.reportShare,
];

/** The radiologist does the technician's work too (small hospitals: one person does everything), and types the report. */
export const RADIOLOGIST_PERMISSIONS: readonly string[] = [
  ...TECHNICIAN_PERMISSIONS,
  P.reportReplace,
];

/**
 * A separate scan-billing desk for a BIG hospital that wants one (people who bill scans only, without any OPD permission).
 * Not created by dev:reset: in the usual hospital the Receptionist bills lab tests and scans together from the
 * Investigations page, using the Receptionist starting set (staff.config.ts).
 */
export const RADIOLOGY_COUNTER_PERMISSIONS: readonly string[] = [
  P.dashboardRead,
  P.ordersRead,
  P.ordersCreate,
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
  P.statusRead,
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
      'Does the scan work too, types or uploads the report, checks and changes it, and sends it',
    permissions: RADIOLOGIST_PERMISSIONS,
  },
  {
    key: 'RADIOLOGY_TECHNICIAN',
    name: 'Radiology Technician',
    description:
      'Does the scan (consent, contrast and film used) and handles the report file: opens, uploads, uploads a new version, prints and sends',
    permissions: TECHNICIAN_PERMISSIONS,
  },
  {
    key: 'RADIOLOGY_COUNTER',
    name: 'Radiology Counter',
    description:
      'For a big hospital: bills scans only and takes the payment (no OPD permission needed). Usually the Receptionist does this from Investigations',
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
