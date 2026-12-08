import type { PrismaClient } from '../generated/prisma';
import {
  ADMIN_EXCLUDED_PERMISSION_CODES,
  SUPER_ADMIN_EXCLUDED_PERMISSION_CODES,
  SYSTEM_ROLE_CODES,
} from './system-roles';
import { DOCTOR_PERMISSION_CODE, ROLE_TEMPLATES } from '../modules/staff/staff.config';

/**
 * Gives the SYSTEM roles (Super Admin and Admin) of hospitals that already exist the permission
 * codes added to the catalog after the hospital was set up (for example the Pharmacy codes).
 *
 * Rules, all enforced here and proved in upgrade-system-roles.spec.ts:
 * - only the two system roles, found by their system code; a custom role is never read or changed;
 * - only ADDS a missing role-permission row; never removes, never switches a row on or off (a row
 *   that exists, even switched off, counts as "not missing" and is left as it is);
 * - the same exclusion lists as ensureSystemRolesForTenant decide what each role may hold;
 * - a dry run (the default) writes nothing; applying twice adds nothing the second time;
 * - one transaction per hospital, with an audit entry that carries permission codes only;
 * - ONE exception to "a custom role is never touched": the ready-made Doctor role. It is found
 *   as a non-system, active role that is named Doctor (or has the template code DOCTOR) AND holds
 *   the doctor's own permission; it only receives the pharmacy.* codes that the Doctor template
 *   holds (today: pharmacy.stock.check, the quantity hint). Same adding-only rules as above.
 */

export type UpgradeOptions = {
  /** false (default in the script) = print only, change nothing. */
  apply: boolean;
  /** Limit the run to one hospital by its code. */
  hospitalCode?: string;
};

export type RoleUpgrade = { roleCode: string; missing: string[] };

export type HospitalUpgrade = {
  hospitalCode: string;
  hospitalName: string;
  roles: RoleUpgrade[];
  warnings: string[];
};

export type UpgradeReport = { applied: boolean; hospitals: HospitalUpgrade[] };

export class UpgradeError extends Error {}

const ROLES: ReadonlyArray<{ code: string; excluded: ReadonlySet<string> }> = [
  { code: SYSTEM_ROLE_CODES.SUPER_ADMIN, excluded: new Set(SUPER_ADMIN_EXCLUDED_PERMISSION_CODES) },
  { code: SYSTEM_ROLE_CODES.BRANCH_ADMIN, excluded: new Set(ADMIN_EXCLUDED_PERMISSION_CODES) },
];

/** The pharmacy.* codes of the ready-made Doctor template: the only codes a Doctor role is given here. */
const DOCTOR_TEMPLATE_PHARMACY_CODES: readonly string[] = (
  ROLE_TEMPLATES.find((t) => t.key === 'DOCTOR')?.permissions ?? []
).filter((code) => code.startsWith('pharmacy.'));

export async function upgradeSystemRoles(
  prisma: PrismaClient,
  options: UpgradeOptions,
): Promise<UpgradeReport> {
  const catalog = await prisma.permission.findMany({
    where: { isActive: true },
    select: { id: true, code: true },
  });
  const hospitals = await prisma.hospital.findMany({
    where: options.hospitalCode ? { code: options.hospitalCode } : {},
    orderBy: { code: 'asc' },
    select: { id: true, code: true, name: true },
  });
  if (options.hospitalCode && hospitals.length === 0) {
    throw new UpgradeError(`No hospital with code ${options.hospitalCode}`);
  }

  const report: UpgradeReport = { applied: options.apply, hospitals: [] };
  for (const hospital of hospitals) {
    const entry: HospitalUpgrade = {
      hospitalCode: hospital.code,
      hospitalName: hospital.name,
      roles: [],
      warnings: [],
    };
    const toAdd: Array<{ roleId: string; permissionId: string }> = [];
    for (const def of ROLES) {
      const role = await prisma.role.findFirst({
        where: { tenantId: hospital.id, code: def.code, isSystem: true },
        select: { id: true },
      });
      if (!role) {
        entry.warnings.push(`system role ${def.code} is missing (not created by this script)`);
        continue;
      }
      const held = new Set(
        (
          await prisma.rolePermission.findMany({
            where: { tenantId: hospital.id, roleId: role.id },
            select: { permissionId: true },
          })
        ).map((r) => r.permissionId),
      );
      const missing = catalog.filter((p) => !def.excluded.has(p.code) && !held.has(p.id));
      entry.roles.push({ roleCode: def.code, missing: missing.map((p) => p.code).sort() });
      for (const p of missing) {
        toAdd.push({ roleId: role.id, permissionId: p.id });
      }
    }
    // the ready-made Doctor role(s) of this hospital (see the header for the exact rule)
    if (DOCTOR_TEMPLATE_PHARMACY_CODES.length > 0) {
      const doctorRoles = await prisma.role.findMany({
        where: {
          tenantId: hospital.id,
          isSystem: false,
          isActive: true,
          OR: [{ code: 'DOCTOR' }, { name: { equals: 'Doctor', mode: 'insensitive' } }],
        },
        select: { id: true, code: true },
        orderBy: { code: 'asc' },
      });
      for (const role of doctorRoles) {
        const rows = await prisma.rolePermission.findMany({
          where: { tenantId: hospital.id, roleId: role.id },
          select: { permissionId: true, isActive: true, permission: { select: { code: true } } },
        });
        const isDoctorRole = rows.some(
          (r) => r.isActive && r.permission.code === DOCTOR_PERMISSION_CODE,
        );
        if (!isDoctorRole) continue;
        const held = new Set(rows.map((r) => r.permissionId));
        const missing = catalog.filter(
          (p) => DOCTOR_TEMPLATE_PHARMACY_CODES.includes(p.code) && !held.has(p.id),
        );
        entry.roles.push({ roleCode: role.code, missing: missing.map((p) => p.code).sort() });
        for (const p of missing) toAdd.push({ roleId: role.id, permissionId: p.id });
      }
    }
    report.hospitals.push(entry);

    if (!options.apply || toAdd.length === 0) {
      continue;
    }
    await prisma.$transaction(async (tx) => {
      // The hospital is the tenant of every write below (the database triggers check it).
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${hospital.id}, true)`;
      await tx.rolePermission.createMany({
        data: toAdd.map((a) => ({ tenantId: hospital.id, ...a })),
        skipDuplicates: true,
      });
      await tx.auditLog.create({
        data: {
          tenantId: hospital.id,
          actorUserId: null,
          action: 'system.roles.upgrade',
          entityType: 'hospital',
          entityId: hospital.id,
          reason: 'system roles upgrade script',
          // Permission codes only (names of what was added), no values.
          metadata: {
            added: Object.fromEntries(
              entry.roles.filter((r) => r.missing.length > 0).map((r) => [r.roleCode, r.missing]),
            ),
          },
        },
      });
    });
  }
  return report;
}
