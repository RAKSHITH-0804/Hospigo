import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { ensureSystemRolesForTenant, seedReferenceData } from '../../prisma/seeds/reference';
import { createOwnerPrisma, requireTestDatabaseUrl } from './db-test.util';
import { UpgradeError, upgradeSystemRoles } from './upgrade-system-roles';

loadEnv({ path: path.resolve(process.cwd(), '../../.env') });

const LATE_CODES = ['pharmacy.stock.read', 'pharmacy.masters.read', 'pharmacy.reports.read'];

/**
 * The owner script that gives EXISTING hospitals the permission codes added to the catalog later.
 * Hospital A and hospital B were both "set up before" the codes; only A is upgraded in each run.
 */
describe('upgrade of system roles for existing hospitals (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(120_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let A: { id: string; code: string; sa: string; ba: string };
  let B: { id: string; code: string; sa: string; ba: string };
  let customRoleId: string;
  let lateIds: string[];

  async function makeOldHospital(label: string) {
    const code = `UPG_${label}_${stamp}`;
    const hospital = await owner.hospital.create({
      data: { code, name: `Upgrade ${label}`, isTest: true },
    });
    const { superAdminRoleId: sa, branchAdminRoleId: ba } = await ensureSystemRolesForTenant(
      owner,
      hospital.id,
    );
    // an old hospital: its system roles were made before the late codes existed
    await owner.rolePermission.deleteMany({
      where: {
        tenantId: hospital.id,
        roleId: { in: [sa, ba] },
        permissionId: { in: lateIds },
      },
    });
    return { id: hospital.id, code, sa, ba };
  }

  const rows = (tenantId: string) =>
    owner.rolePermission.findMany({
      where: { tenantId },
      orderBy: [{ roleId: 'asc' }, { permissionId: 'asc' }],
    });
  const audits = (tenantId: string) =>
    owner.auditLog.findMany({ where: { tenantId, action: 'system.roles.upgrade' } });

  beforeAll(async () => {
    await seedReferenceData(owner);
    lateIds = (await owner.permission.findMany({ where: { code: { in: LATE_CODES } } })).map(
      (p) => p.id,
    );
    expect(lateIds).toHaveLength(LATE_CODES.length);
    A = await makeOldHospital('A');
    B = await makeOldHospital('B');

    // a custom role of A with one permission on and one switched off, never to be touched
    const perms = await owner.permission.findMany({
      where: { code: { in: ['opd.visits.read', 'opd.billing.read'] } },
    });
    const custom = await owner.role.create({
      data: { tenantId: A.id, code: `CUSTOM_${stamp}`, name: 'Custom' },
    });
    customRoleId = custom.id;
    await owner.rolePermission.create({
      data: { tenantId: A.id, roleId: custom.id, permissionId: perms[0]!.id },
    });
    await owner.rolePermission.create({
      data: { tenantId: A.id, roleId: custom.id, permissionId: perms[1]!.id, isActive: false },
    });
  });

  afterAll(async () => {
    await owner.$disconnect();
  });

  it('a dry run lists, per role, what would be added and changes nothing', async () => {
    const before = await rows(A.id);
    const report = await upgradeSystemRoles(owner, { apply: false, hospitalCode: A.code });
    expect(report.applied).toBe(false);
    expect(report.hospitals).toHaveLength(1);
    const roles = Object.fromEntries(
      report.hospitals[0]!.roles.map((r) => [r.roleCode, r.missing]),
    );
    expect(roles.SUPER_ADMIN).toEqual([...LATE_CODES].sort());
    expect(roles.BRANCH_ADMIN).toEqual([...LATE_CODES].sort());
    expect(await rows(A.id)).toEqual(before);
    expect(await audits(A.id)).toHaveLength(0);
  });

  it('apply adds exactly the missing codes to both system roles, with an audit entry of codes only', async () => {
    const report = await upgradeSystemRoles(owner, { apply: true, hospitalCode: A.code });
    expect(report.applied).toBe(true);
    for (const roleId of [A.sa, A.ba]) {
      const held = await owner.rolePermission.findMany({
        where: { tenantId: A.id, roleId, permissionId: { in: lateIds }, isActive: true },
      });
      expect(held).toHaveLength(LATE_CODES.length);
    }
    const entries = await audits(A.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.actorUserId).toBeNull();
    const added = (entries[0]!.metadata as { added: Record<string, string[]> }).added;
    expect(added.SUPER_ADMIN).toEqual([...LATE_CODES].sort());
    // codes (names) only: nothing but permission codes in the metadata
    expect(JSON.stringify(entries[0]!.metadata)).not.toMatch(/@|password|token/i);
  });

  it('a second apply is a no-op: nothing reported, no row added, no new audit entry', async () => {
    const before = await rows(A.id);
    const report = await upgradeSystemRoles(owner, { apply: true, hospitalCode: A.code });
    expect(report.hospitals[0]!.roles.every((r) => r.missing.length === 0)).toBe(true);
    expect(await rows(A.id)).toEqual(before);
    expect(await audits(A.id)).toHaveLength(1);
  });

  it('a custom role is left exactly as it was (on, switched off, and its active flag)', async () => {
    const custom = await owner.rolePermission.findMany({
      where: { tenantId: A.id, roleId: customRoleId },
      orderBy: { permissionId: 'asc' },
    });
    expect(custom).toHaveLength(2);
    expect(custom.map((r) => r.isActive).sort()).toEqual([false, true]);
    expect((await owner.role.findUniqueOrThrow({ where: { id: customRoleId } })).isActive).toBe(
      true,
    );
  });

  it('another hospital is unaffected by a run limited to A, and gets its codes in its own run', async () => {
    const stillMissing = await owner.rolePermission.count({
      where: { tenantId: B.id, roleId: { in: [B.sa, B.ba] }, permissionId: { in: lateIds } },
    });
    expect(stillMissing).toBe(0);
    expect(await audits(B.id)).toHaveLength(0);

    await upgradeSystemRoles(owner, { apply: true, hospitalCode: B.code });
    const now = await owner.rolePermission.count({
      where: { tenantId: B.id, roleId: { in: [B.sa, B.ba] }, permissionId: { in: lateIds } },
    });
    expect(now).toBe(LATE_CODES.length * 2);
  });

  it('never removes and never switches a row: a switched-off row and an extra row stay as they are', async () => {
    const off = await owner.permission.findFirstOrThrow({ where: { code: LATE_CODES[0]! } });
    await owner.rolePermission.updateMany({
      where: { tenantId: A.id, roleId: A.ba, permissionId: off.id },
      data: { isActive: false },
    });
    // a code the Super Admin role is held back from, granted by hand
    const excluded = await owner.permission.findFirstOrThrow({
      where: { code: 'opd.visits.create' },
    });
    await owner.rolePermission.upsert({
      where: {
        tenantId_roleId_permissionId: {
          tenantId: A.id,
          roleId: A.sa,
          permissionId: excluded.id,
        },
      },
      create: { tenantId: A.id, roleId: A.sa, permissionId: excluded.id },
      update: { isActive: true },
    });
    const before = await rows(A.id);

    const report = await upgradeSystemRoles(owner, { apply: true, hospitalCode: A.code });

    expect(report.hospitals[0]!.roles.every((r) => r.missing.length === 0)).toBe(true);
    expect(await rows(A.id)).toEqual(before);
  });

  it('refuses an unknown hospital code, and warns (does not create) when a system role is missing', async () => {
    await expect(
      upgradeSystemRoles(owner, { apply: false, hospitalCode: 'NO_SUCH_HOSPITAL' }),
    ).rejects.toThrow(UpgradeError);

    const noRoles = await owner.hospital.create({
      data: { code: `UPG_N_${stamp}`, name: 'No roles', isTest: true },
    });
    const report = await upgradeSystemRoles(owner, { apply: true, hospitalCode: noRoles.code });
    expect(report.hospitals[0]!.warnings).toHaveLength(2);
    expect(await owner.role.count({ where: { tenantId: noRoles.id } })).toBe(0);
  });
});
