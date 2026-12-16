/**
 * npm run prisma:seed-browser-people -w @hospigo/api
 *
 * Creates the two Pharmacy people the BROWSER and POSTMAN tests sign in as (a Pharmacist and a
 * PharmacyAdmin at the first fixture hospital, which has Pharmacy on), and the four Radiology people (Radiologist,
 * Technician, Counter, Admin) after switching Radiology on there with two kinds of scan and a few priced scans. They are made by their own step, not by the
 * fixture seed: they are made by npm run e2e:fresh as a step of their own, from the same starting sets a SuperAdmin
 * picks in Staff and Roles. Writes to hospigo_test ONLY (the guard refuses any other database before a
 * connection is made). Login: the branch access code of the main branch, the email below, the password
 * SEED_STAFF_PASSWORD.
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { assertFixtureDatabase } from '../src/config/fixture-seed-guard';
import { PrismaClient } from '../src/generated/prisma';
import { PHARMACY_ROLE_TEMPLATES } from '../src/modules/pharmacy-stock/pharmacy-roles';
import { ensureBranchRole, ensureMembership, upsertUser } from '../prisma/seeds/dev-tenants';
import { RADIOLOGY_ROLE_TEMPLATES } from '../src/modules/radiology-core/radiology-roles';
import { seedRadiologyShowcase } from '../src/database/showcase/showcase-radiology';
import {
  FIXTURE_PHARMACY_PEOPLE,
  FIXTURE_RADIOLOGY_PEOPLE,
  emailOfPerson,
} from '../prisma/seeds/fixture-catalog';

loadEnv({ path: path.resolve(__dirname, '../../../.env') });

const HOSPITAL_CODE = 'LAKESHORE';
const EMAIL_SLUG = 'lakeshore';

const BROWSER_PHARMACY_PEOPLE = [
  { code: 'PH001', name: FIXTURE_PHARMACY_PEOPLE.pharmacist, roleKey: 'PHARMACIST' },
  { code: 'PA001', name: FIXTURE_PHARMACY_PEOPLE.pharmacyAdmin, roleKey: 'PHARMACY_ADMIN' },
] as const;

const BROWSER_RADIOLOGY_PEOPLE = [
  { code: 'RD001', name: FIXTURE_RADIOLOGY_PEOPLE.radiologist, roleKey: 'RADIOLOGIST' },
  { code: 'RD002', name: FIXTURE_RADIOLOGY_PEOPLE.technician, roleKey: 'RADIOLOGY_TECHNICIAN' },
  { code: 'RD003', name: FIXTURE_RADIOLOGY_PEOPLE.counter, roleKey: 'RADIOLOGY_COUNTER' },
  { code: 'RA001', name: FIXTURE_RADIOLOGY_PEOPLE.admin, roleKey: 'RADIOLOGY_ADMIN' },
] as const;

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL_OWNER_TEST || process.env.DATABASE_URL_OWNER;
  assertFixtureDatabase(url);
  const password = process.env.SEED_STAFF_PASSWORD;
  if (!password) {
    throw new Error('SEED_STAFF_PASSWORD must be set in .env');
  }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url! }) });
  try {
    const hospital = await prisma.hospital.findUnique({ where: { code: HOSPITAL_CODE } });
    const main = hospital
      ? await prisma.branch.findFirst({ where: { tenantId: hospital.id, isMain: true } })
      : null;
    if (!hospital || !main) {
      throw new Error(`${HOSPITAL_CODE} is missing: run npm run prisma:seed-fixtures first`);
    }
    for (const person of BROWSER_PHARMACY_PEOPLE) {
      const template = PHARMACY_ROLE_TEMPLATES.find((t) => t.key === person.roleKey)!;
      const role = await prisma.role.upsert({
        where: { tenantId_code: { tenantId: hospital.id, code: template.key } },
        create: {
          tenantId: hospital.id,
          code: template.key,
          name: template.name,
          description: template.description,
          isSystem: false,
        },
        update: { name: template.name, description: template.description, isActive: true },
      });
      for (const code of template.permissions) {
        const permission = await prisma.permission.findUniqueOrThrow({ where: { code } });
        await prisma.rolePermission.upsert({
          where: {
            tenantId_roleId_permissionId: {
              tenantId: hospital.id,
              roleId: role.id,
              permissionId: permission.id,
            },
          },
          create: { tenantId: hospital.id, roleId: role.id, permissionId: permission.id },
          update: { isActive: true },
        });
      }
      const user = await upsertUser(prisma, {
        tenantId: hospital.id,
        code: person.code,
        email: emailOfPerson(person.name, EMAIL_SLUG),
        displayName: person.name,
        password,
      });
      await ensureMembership(prisma, hospital.id, user.id, main.id);
      await ensureBranchRole(prisma, hospital.id, user.id, role.id, main.id);
    }
    console.log('Browser-test Pharmacy people are ready.');

    // Radiology: switch the module on for this hospital (both branches), then make the people from the starting sets
    const radiology = await prisma.module.findUniqueOrThrow({ where: { code: 'RADIOLOGY' } });
    await prisma.hospitalModuleSubscription.upsert({
      where: { tenantId_moduleId: { tenantId: hospital.id, moduleId: radiology.id } },
      create: { tenantId: hospital.id, moduleId: radiology.id, isActive: true },
      update: { isActive: true },
    });
    const branches = await prisma.branch.findMany({ where: { tenantId: hospital.id } });
    for (const branch of branches) {
      await prisma.branchModule.upsert({
        where: {
          tenantId_branchId_moduleId: {
            tenantId: hospital.id,
            branchId: branch.id,
            moduleId: radiology.id,
          },
        },
        create: {
          tenantId: hospital.id,
          branchId: branch.id,
          moduleId: radiology.id,
          enabledByIndigo: true,
          restrictedByHospital: false,
          isActive: true,
        },
        update: { enabledByIndigo: true, restrictedByHospital: false, isActive: true },
      });
    }
    const setupUser = await prisma.user.findFirstOrThrow({
      where: { tenantId: hospital.id },
      orderBy: { createdAt: 'asc' },
    });
    await seedRadiologyShowcase(prisma, {
      tenantId: hospital.id,
      branchIds: branches.map((b) => b.id),
      userId: setupUser.id,
    });
    for (const person of BROWSER_RADIOLOGY_PEOPLE) {
      const template = RADIOLOGY_ROLE_TEMPLATES.find((t) => t.key === person.roleKey)!;
      const role = await prisma.role.upsert({
        where: { tenantId_code: { tenantId: hospital.id, code: template.key } },
        create: {
          tenantId: hospital.id,
          code: template.key,
          name: template.name,
          description: template.description,
          isSystem: false,
        },
        update: { name: template.name, description: template.description, isActive: true },
      });
      for (const code of template.permissions) {
        const permission = await prisma.permission.findUniqueOrThrow({ where: { code } });
        await prisma.rolePermission.upsert({
          where: {
            tenantId_roleId_permissionId: {
              tenantId: hospital.id,
              roleId: role.id,
              permissionId: permission.id,
            },
          },
          create: { tenantId: hospital.id, roleId: role.id, permissionId: permission.id },
          update: { isActive: true },
        });
      }
      const user = await upsertUser(prisma, {
        tenantId: hospital.id,
        code: person.code,
        email: emailOfPerson(person.name, EMAIL_SLUG),
        displayName: person.name,
        password,
      });
      await ensureMembership(prisma, hospital.id, user.id, main.id);
      await ensureBranchRole(prisma, hospital.id, user.id, role.id, main.id);
    }
    console.log('Browser-test Radiology people are ready.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
