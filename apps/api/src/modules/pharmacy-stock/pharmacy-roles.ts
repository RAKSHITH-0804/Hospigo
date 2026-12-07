import { PHARMACY_PERMISSION } from './pharmacy-stock.config';
/**
 * Starting sets for the Pharmacy module (plan, section 2). They are only ticked-box lists a
 * SuperAdmin can start a role from; no code ever checks a role name, only the permission codes.
 * Super Admin and Admin do not need a set: they receive every Pharmacy code automatically
 * (see system-roles.ts).
 */
export const PHARMACIST_PERMISSIONS: readonly string[] = [
  PHARMACY_PERMISSION.inboxRead,
  PHARMACY_PERMISSION.dispenseWrite,
  PHARMACY_PERMISSION.salesWrite,
  PHARMACY_PERMISSION.customersRead,
  PHARMACY_PERMISSION.prescriptionsPrint,
  PHARMACY_PERMISSION.stockRead,
  PHARMACY_PERMISSION.stockAdjust,
  PHARMACY_PERMISSION.mastersRead,
  // billing (Parts 8 to 19): the counter needs these; discounts and customers stay with the admin
  PHARMACY_PERMISSION.salesPriceChange,
  PHARMACY_PERMISSION.offersApply,
  PHARMACY_PERMISSION.creditSell,
  PHARMACY_PERMISSION.creditSettle,
  PHARMACY_PERMISSION.returnsCreate,
  PHARMACY_PERMISSION.shiftUse,
];

export const PHARMACY_ADMIN_PERMISSIONS: readonly string[] = [
  ...PHARMACIST_PERMISSIONS,
  PHARMACY_PERMISSION.stockReceive,
  PHARMACY_PERMISSION.stockWriteoff,
  PHARMACY_PERMISSION.stockAudit,
  PHARMACY_PERMISSION.stockCheck,
  PHARMACY_PERMISSION.stockImport,
  PHARMACY_PERMISSION.mastersWrite,
  PHARMACY_PERMISSION.returnsApprove,
  PHARMACY_PERMISSION.reportsRead,
  PHARMACY_PERMISSION.settingsWrite,
  PHARMACY_PERMISSION.salesRead,
  PHARMACY_PERMISSION.salesDiscount,
  PHARMACY_PERMISSION.offersManage,
  PHARMACY_PERMISSION.customersWrite,
  PHARMACY_PERMISSION.shiftReview,
  PHARMACY_PERMISSION.registerRead,
  PHARMACY_PERMISSION.departmentSupply,
];

export const PHARMACY_ROLE_TEMPLATES: ReadonlyArray<{
  key: string;
  name: string;
  description: string;
  permissions: readonly string[];
}> = [
  {
    key: 'PHARMACIST',
    name: 'Pharmacist',
    description: 'Dispenses, sells at the counter, sees stock and corrects a batch with a reason',
    permissions: PHARMACIST_PERMISSIONS,
  },
  {
    key: 'PHARMACY_ADMIN',
    name: 'Pharmacy Admin',
    description:
      'Everything a Pharmacist does, plus receiving goods and cost prices, write-offs, masters, reports and settings',
    permissions: PHARMACY_ADMIN_PERMISSIONS,
  },
];
