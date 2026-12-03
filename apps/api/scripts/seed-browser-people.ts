/**
 * npm run prisma:seed-browser-people -w @hospigo/api
 *
 * Creates the two Pharmacy people the BROWSER and POSTMAN tests sign in as (a Pharmacist and a
 * PharmacyAdmin at the first test clinic, which has Pharmacy on). They are test people, not fixtures of the
 * seed: they are made by npm run e2e:fresh as a step of their own, from the same starting sets a SuperAdmin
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

loadEnv({ path: path.resolve(__dirname, '../../../.env') });

const HOSPITAL_CODE = 'DEMO_NORTH';
const EMAIL_DOMAIN = 'demo-north.example.test';

const BROWSER_PHARMACY_PEOPLE = [
  { code: 'PH001', emailLocal: 'pharmacist1', name: 'Pharmacist North', roleKey: 'PHARMACIST' },
  {
    code: 'PA001',
    emailLocal: 'pharmacyadmin1',
    name: 'Pharmacy Admin North',
    roleKey: 'PHARMACY_ADMIN',
  },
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
        email: `${person.emailLocal}@${EMAIL_DOMAIN}`,
        displayName: person.name,
        password,
      });
      await ensureMembership(prisma, hospital.id, user.id, main.id);
      await ensureBranchRole(prisma, hospital.id, user.id, role.id, main.id);
    }
    console.log('Browser-test Pharmacy people are ready.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
