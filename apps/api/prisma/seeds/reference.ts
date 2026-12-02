import type { PrismaClient } from '../../src/generated/prisma';
import {
  BUILTIN_FIELD_DEFAULT_SECTION,
  PatientFieldSection,
} from '../../src/modules/patients/patient-field-sections';
import { IMPORT_TYPE_CODES, IMPORT_TYPE_NAMES } from '../../src/modules/imports/import.config';
import { MODULES, PERMISSIONS } from './modules';

/** Idempotent prod-safe catalog seed (modules, permissions). System role templates are per-tenant. */
export async function seedReferenceData(prisma: PrismaClient): Promise<void> {
  for (const item of MODULES) {
    await prisma.module.upsert({
      where: { code: item.code },
      create: { code: item.code, name: item.name },
      update: { name: item.name, isActive: true },
    });
  }

  for (const item of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: item.code },
      create: { code: item.code, description: item.description },
      update: { description: item.description, isActive: true },
    });
  }

  for (const item of PATIENT_FIELD_CATALOG) {
    await prisma.patientFieldCatalog.upsert({
      where: { key: item.key },
      create: item,
      update: {
        defaultLabel: item.defaultLabel,
        dataType: item.dataType,
        canDisable: item.canDisable,
        alwaysRequired: item.alwaysRequired,
        defaultSection: item.defaultSection,
      },
    });
  }

  // Step 8b: the kinds of Excel upload the batch engine knows (a global catalog; hospitals only read it).
  for (const code of IMPORT_TYPE_CODES) {
    await prisma.importType.upsert({
      where: { code },
      create: { code, name: IMPORT_TYPE_NAMES[code], isActive: true },
      update: { name: IMPORT_TYPE_NAMES[code], isActive: true },
    });
  }

  console.log('Reference catalog seeded.');
}

/** System patient fields — defaults only; hospitals override via patient_field_settings. */
const PATIENT_FIELD_CATALOG = [
  {
    key: 'name',
    defaultLabel: 'Full name',
    dataType: 'TEXT',
    canDisable: false,
    alwaysRequired: true,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.name ?? PatientFieldSection.PERSONAL,
  },
  {
    key: 'gender',
    defaultLabel: 'Gender',
    dataType: 'TEXT',
    canDisable: true,
    alwaysRequired: false,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.gender ?? PatientFieldSection.PERSONAL,
  },
  {
    key: 'date_of_birth',
    defaultLabel: 'Date of birth',
    dataType: 'DATE',
    canDisable: false,
    alwaysRequired: true,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.date_of_birth ?? PatientFieldSection.PERSONAL,
  },
  {
    key: 'phone',
    defaultLabel: 'Phone',
    dataType: 'TEXT',
    canDisable: false,
    alwaysRequired: true,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.phone ?? PatientFieldSection.CONTACT,
  },
  {
    key: 'email',
    defaultLabel: 'Email',
    dataType: 'TEXT',
    canDisable: true,
    alwaysRequired: false,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.email ?? PatientFieldSection.CONTACT,
  },
  {
    key: 'address_street',
    defaultLabel: 'Street',
    dataType: 'TEXT',
    canDisable: true,
    alwaysRequired: false,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.address_street ?? PatientFieldSection.ADDRESS,
  },
  {
    key: 'address_cross',
    defaultLabel: 'Cross',
    dataType: 'TEXT',
    canDisable: true,
    alwaysRequired: false,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.address_cross ?? PatientFieldSection.ADDRESS,
  },
  {
    key: 'address_area',
    defaultLabel: 'Area',
    dataType: 'TEXT',
    canDisable: true,
    alwaysRequired: false,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.address_area ?? PatientFieldSection.ADDRESS,
  },
  {
    key: 'address_city',
    defaultLabel: 'City',
    dataType: 'TEXT',
    canDisable: true,
    alwaysRequired: false,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.address_city ?? PatientFieldSection.ADDRESS,
  },
  {
    key: 'address_state',
    defaultLabel: 'State',
    dataType: 'TEXT',
    canDisable: true,
    alwaysRequired: false,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.address_state ?? PatientFieldSection.ADDRESS,
  },
  {
    key: 'address_pincode',
    defaultLabel: 'PIN code',
    dataType: 'TEXT',
    canDisable: true,
    alwaysRequired: false,
    defaultSection: BUILTIN_FIELD_DEFAULT_SECTION.address_pincode ?? PatientFieldSection.ADDRESS,
  },
] as const;

export {
  ADMIN_EXCLUDED_PERMISSION_CODES,
  SUPER_ADMIN_EXCLUDED_PERMISSION_CODES,
  SYSTEM_ROLE_CODES,
  ensureSystemRolesForTenant,
} from '../../src/database/system-roles';
