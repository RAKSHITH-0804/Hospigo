/** Limits and fixed lists of the staff and roles screens. One place, no magic numbers. */
import { PHARMACY_ROLE_TEMPLATES } from '../pharmacy-stock/pharmacy-roles';
import { RADIOLOGY_ROLE_TEMPLATES } from '../radiology-core/radiology-roles';

export const STAFF_LIMITS = {
  nameMax: 100,
  emailMax: 254,
  phoneMax: 20,
  roleNameMax: 60,
  roleDescriptionMax: 200,
  maxRolesPerPerson: 5,
  maxCustomRoles: 50,
  maxPermissionsPerRole: 200,
  searchMax: 80,
  pageSizeDefault: 25,
  pageSizeMax: 100,
  /** A person whose email changed in this time (ms) gets no reset link yet. */
  resetAfterEmailChangeMs: 3_600_000,
} as const;

export const STAFF_CODE_LIMITS = {
  defaultPrefix: 'STF',
  defaultMinWidth: 3,
  prefixMax: 6,
  minWidthMin: 1,
  minWidthMax: 8,
} as const;

/** The system roles every hospital has (created with the hospital, never edited here). */
export const SUPER_ADMIN_ROLE_CODE = 'SUPER_ADMIN';
export const BRANCH_ADMIN_ROLE_CODE = 'BRANCH_ADMIN';
/** Retired in Phase 2.2 (HQ no longer enters hospitals); switched off by a migration, never shown or given. */
export const RETIRED_ROLE_CODES: readonly string[] = ['TENANT_ADMIN', 'INDIGO_EMPLOYEE'];

/** The permission that makes a person a doctor: giving a role that holds it creates the doctor profile. */
export const DOCTOR_PERMISSION_CODE = 'opd.doctors.own';

/** Doctor profile codes made here: DR001, DR002, ... */
export const DOCTOR_CODE_PREFIX = 'DR';
export const DOCTOR_CODE_WIDTH = 3;

/**
 * The daily-work permissions (the floor: reception, nurse, doctor). Anyone who may give a role to
 * staff may give these even if they do not hold them themselves, because the Admin roles are kept
 * away from them on purpose (an Admin does not take cash or write notes). Every other permission
 * is an administrative power: it can only be given by someone who holds it.
 */
export const FLOOR_PERMISSION_CODES: readonly string[] = [
  'opd.masters.read',
  'patients.registry.read',
  'patients.registry.write',
  'opd.visits.create',
  'opd.visits.read',
  'opd.billing.collect',
  'opd.billing.read',
  'opd.queue.read',
  'opd.vitals.read',
  'opd.vitals.write',
  'opd.notes.read',
  'opd.notes.write',
  'opd.prints.clinical',
  'opd.investigations.order',
  'opd.investigations.bill',
  'opd.refunds.request',
  // the Admin roles are kept away from these two on purpose (reception tasks), so any role giver may hand them out
  'opd.reportreview.create',
  'radiology.orders.create',
  'opd.doctors.own',
  // Step 2.1b: a doctor may read any patient of the hospital with the history (views are logged)
  'patients.history.view_all',
  // the doctor's quantity hint under a medicine (a quantity only). A floor permission so that a hospital or
  // branch WITHOUT the Pharmacy can still give the Doctor role (nobody there holds a Pharmacy code).
  'pharmacy.stock.check',
  // Inpatient daily work (reception, ward nurse, consultant doctor). ipd.refunds.approve, ipd.discounts.approve and
  // ipd.setup.write are NOT here on purpose: only a person who holds them (Super Admin, Admin) may give them.
  // ipd.discharge is not here either (OPD has no equivalent): giving it, or the Doctor set, needs a holder.
  'ipd.board.read',
  'ipd.admissions.read',
  'ipd.admissions.create',
  'ipd.beds.allot',
  'ipd.deposits.collect',
  'ipd.refunds.request',
  'ipd.charges.read',
  'ipd.insurance.manage',
  'ipd.discharge.request',
  'ipd.sheets.read',
  'ipd.sheets.write',
  'ipd.sheets.sign',
  'ipd.tally.write',
  'ipd.tally.sign',
  'ipd.orders.raise',
  'ipd.indent.raise',
];

/** Ready-made roles a SuperAdmin can start from (the same lists the demo hospitals use). */
export const ROLE_TEMPLATES: ReadonlyArray<{
  key: string;
  name: string;
  description: string;
  permissions: readonly string[];
}> = [
  {
    key: 'RECEPTIONIST',
    name: 'Receptionist',
    description: 'Registers patients, makes visits and takes payment',
    permissions: [
      'opd.masters.read',
      'patients.registry.read',
      'patients.registry.write',
      'opd.visits.create',
      'opd.visits.read',
      'opd.billing.collect',
      'opd.billing.read',
      'opd.queue.read',
      'opd.investigations.bill',
      'opd.refunds.request',
      'opd.prints.clinical',
      // a patient returns with a ready scan report: a Report review visit (no token, no fee)
      'opd.reportreview.create',
      // Radiology: the reception bills lab tests and scans together (one bill, one receipt), sees the scan status and
      // can open and print the report for the patient. These codes open no Radiology menu (see the web nav).
      'radiology.orders.read',
      'radiology.orders.create',
      'radiology.bills.collect',
      'radiology.bills.read',
      'radiology.report.read',
      'radiology.status.read',
      // Inpatient: admission and bed, deposit, refund request, charges, insurance, asking for discharge
      'ipd.board.read',
      'ipd.admissions.read',
      'ipd.admissions.create',
      'ipd.beds.allot',
      'ipd.deposits.collect',
      'ipd.refunds.request',
      'ipd.charges.read',
      // not a floor code: only someone who holds it may give it
      'ipd.charges.write',
      'ipd.insurance.manage',
      'ipd.discharge.request',
    ],
  },
  {
    key: 'NURSE',
    name: 'Nurse',
    description: 'Records vitals and sees the queue and notes',
    permissions: [
      'opd.masters.read',
      'patients.registry.read',
      'opd.visits.read',
      'opd.queue.read',
      'opd.vitals.read',
      'opd.vitals.write',
      'opd.notes.read',
      'opd.prints.clinical',
      'opd.reportreview.create',
      // Inpatient ward work: the board, the sheets, the tally, orders, indents, asking for discharge
      'ipd.board.read',
      'ipd.admissions.read',
      'ipd.sheets.read',
      'ipd.sheets.write',
      'ipd.tally.write',
      'ipd.orders.raise',
      'ipd.indent.raise',
      'ipd.discharge.request',
    ],
  },
  {
    key: 'DOCTOR',
    name: 'Doctor',
    description: 'Consults, writes notes and prescriptions, orders tests',
    permissions: [
      'opd.masters.read',
      'patients.registry.read',
      'opd.visits.read',
      'opd.queue.read',
      'opd.vitals.read',
      'opd.vitals.write',
      'opd.notes.read',
      'opd.notes.write',
      'opd.investigations.order',
      'opd.doctors.own',
      'patients.history.view_all',
      // the quantity hint under a medicine while writing a prescription (a quantity only)
      'pharmacy.stock.check',
      // the doctor reads the report of their own patient's scan (only their own visits; never the work list)
      'radiology.report.read',
      // Inpatient: the consultant reads and signs the sheets and the tally, and discharges
      'ipd.admissions.read',
      'ipd.sheets.read',
      'ipd.sheets.write',
      'ipd.sheets.sign',
      'ipd.tally.sign',
      // order tests and scans from the patient's file (charged to the admission)
      'ipd.orders.raise',
      'ipd.discharge',
    ],
  },
  {
    // an outside consultant's login: only signing his own visits, no patient history and no doctor profile
    key: 'VISITING_DOCTOR',
    name: 'Visiting doctor',
    description: 'Outside consultant: signs only their own inpatient visits',
    permissions: ['ipd.tally.sign'],
  },
  ...PHARMACY_ROLE_TEMPLATES,
  ...RADIOLOGY_ROLE_TEMPLATES,
];
