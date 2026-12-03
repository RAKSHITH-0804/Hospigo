import type { PrismaClient } from '../../src/generated/prisma';
import { PHARMACY_ROLE_TEMPLATES } from '../../src/modules/pharmacy-stock/pharmacy-roles';

/**
 * Dev-only demo logins of the Pharmacy module (called by seedDevTenants for a demo hospital that
 * has Pharmacy switched on). The two roles are made from the SAME starting sets a SuperAdmin picks
 * in Staff and Roles; no code checks the role names. Login: branch access code of the main branch,
 * the email below, password SEED_STAFF_PASSWORD (the same as the OPD mock staff).
 */
export const DEV_PHARMACY_STAFF = [
  { code: 'PH001', emailLocal: 'pharmacist1', name: 'Pharmacist', roleKey: 'PHARMACIST' },
  {
    code: 'PA001',
    emailLocal: 'pharmacyadmin1',
    name: 'Pharmacy Admin',
    roleKey: 'PHARMACY_ADMIN',
  },
] as const;

/** The three small helpers of dev-tenants.ts, passed in so the two files do not import each other. */
export type DevSeedHelpers = {
  upsertUser: (
    prisma: PrismaClient,
    input: {
      tenantId: string;
      code: string;
      email: string;
      displayName: string;
      password: string;
    },
  ) => Promise<{ id: string }>;
  ensureMembership: (
    prisma: PrismaClient,
    tenantId: string,
    userId: string,
    branchId: string,
  ) => Promise<void>;
  ensureBranchRole: (
    prisma: PrismaClient,
    tenantId: string,
    userId: string,
    roleId: string,
    branchId: string,
  ) => Promise<void>;
};

export async function seedDevPharmacyStaff(
  prisma: PrismaClient,
  args: { tenantId: string; mainBranchId: string; staffPassword: string; emailDomain: string },
  helpers: DevSeedHelpers,
): Promise<void> {
  for (const person of DEV_PHARMACY_STAFF) {
    const template = PHARMACY_ROLE_TEMPLATES.find((t) => t.key === person.roleKey)!;
    const role = await prisma.role.upsert({
      where: { tenantId_code: { tenantId: args.tenantId, code: template.key } },
      create: {
        tenantId: args.tenantId,
        code: template.key,
        name: template.name,
        description: template.description,
        isSystem: false,
      },
      update: { name: template.name, description: template.description, isActive: true },
    });
    for (const code of template.permissions) {
      const perm = await prisma.permission.findUniqueOrThrow({ where: { code } });
      await prisma.rolePermission.upsert({
        where: {
          tenantId_roleId_permissionId: {
            tenantId: args.tenantId,
            roleId: role.id,
            permissionId: perm.id,
          },
        },
        create: { tenantId: args.tenantId, roleId: role.id, permissionId: perm.id },
        update: { isActive: true },
      });
    }
    const user = await helpers.upsertUser(prisma, {
      tenantId: args.tenantId,
      code: person.code,
      email: `${person.emailLocal}@${args.emailDomain}`,
      displayName: `Demo ${person.name}`,
      password: args.staffPassword,
    });
    await helpers.ensureMembership(prisma, args.tenantId, user.id, args.mainBranchId);
    await helpers.ensureBranchRole(prisma, args.tenantId, user.id, role.id, args.mainBranchId);
  }
}
