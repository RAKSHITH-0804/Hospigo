/**
 * Starting sets for the Pharmacy module (plan, section 2). They are only ticked-box lists a
 * SuperAdmin can start a role from; no code ever checks a role name, only the permission codes.
 * Super Admin and Admin do not need a set: they receive every Pharmacy code automatically
 * (see system-roles.ts).
 */
export const PHARMACIST_PERMISSIONS: readonly string[] = [
  'pharmacy.inbox.read',
  'pharmacy.dispense.write',
  'pharmacy.sales.write',
  'pharmacy.customers.read',
  'pharmacy.prescriptions.print',
  'pharmacy.stock.read',
  'pharmacy.stock.receive',
  'pharmacy.masters.read',
];

export const PHARMACY_ADMIN_PERMISSIONS: readonly string[] = [
  ...PHARMACIST_PERMISSIONS,
  'pharmacy.stock.adjust',
  'pharmacy.stock.writeoff',
  'pharmacy.stock.audit',
  'pharmacy.masters.write',
  'pharmacy.returns.approve',
  'pharmacy.reports.read',
  'pharmacy.settings.write',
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
    description: 'Dispenses, sells at the counter, receives and sees stock',
    permissions: PHARMACIST_PERMISSIONS,
  },
  {
    key: 'PHARMACY_ADMIN',
    name: 'Pharmacy Admin',
    description:
      'Everything a Pharmacist does, plus stock corrections, masters, reports and settings',
    permissions: PHARMACY_ADMIN_PERMISSIONS,
  },
];
