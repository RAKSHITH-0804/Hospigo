/**
 * docs/security/protect-super-admin-plan.md, steps 4 and 5: the account rules of the database itself.
 *
 * Everything "as the app" runs on the application's login through TenantDb, exactly like a route that
 * forgot its own check. The owner login makes the fixtures and is also proved to stay free.
 */
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import type { HttpException } from '@nestjs/common';
import type { Client } from 'pg';
import { runWithContext } from '../common/request-context';
import {
  guardRoles,
  levelOfUser,
  requireAnotherSuperAdmin,
  USER_INCLUDE,
} from '../modules/staff/account-guard';
import {
  createAppPrisma,
  createOwnerPrisma,
  createPgClient,
  createTenantDb,
  hospitalContext,
} from './db-test.util';
import { ensureSystemRolesForTenant } from './system-roles';
import type { TenantTx } from './tenant-db';

loadEnv({ path: path.resolve(process.cwd(), '../../.env') });
loadEnv({ path: path.resolve(process.cwd(), '.env') });

type Hospital = {
  tenant: string;
  main: string;
  east: string;
  roles: { superAdmin: string; admin: string; manager: string; roleMaker: string; desk: string };
};

describe('account rules in the database', () => {
  jest.setTimeout(180_000);

  const owner = createOwnerPrisma();
  const app = createAppPrisma();
  const db = createTenantDb(app);
  const permissions = new Map<string, string>();
  const stamp = Date.now();
  let seq = 0;

  /** A write as the application: `actor` is the signed-in person, null when nobody is. */
  const as = <T>(tenant: string, actor: string | null, fn: (tx: TenantTx) => Promise<T>) =>
    runWithContext(hospitalContext(tenant, { userId: actor }), () => db.withTenant(fn));

  async function refusedAs(reason: string, write: Promise<unknown>): Promise<void> {
    const error = (await write.then(
      () => null,
      (e: unknown) => e,
    )) as HttpException | null;
    expect(error).not.toBeNull();
    if (!error!.getStatus) throw error; // some other failure: show it
    expect(error!.getStatus()).toBe(409);
    expect(error!.getResponse()).toEqual({ statusCode: 409, code: 'STAFF_CONFLICT', reason });
  }

  async function makeHospital(label: string): Promise<Hospital> {
    const code = `ARD_${label}_${stamp}_${++seq}`;
    const hospital = await owner.hospital.create({
      data: {
        code,
        name: `Account rules ${label}`,
        isTest: true,
        branches: {
          create: [
            { code: 'MAIN', name: 'Main', isMain: true, accessCode: `${code}-main`.toLowerCase() },
            { code: 'EAST', name: 'East', isMain: false, accessCode: `${code}-east`.toLowerCase() },
          ],
        },
      },
      include: { branches: true },
    });
    const tenant = hospital.id;
    const { superAdminRoleId, branchAdminRoleId } = await ensureSystemRolesForTenant(owner, tenant);
    const custom = async (roleCode: string, codes: string[]) => {
      const role = await owner.role.create({
        data: { tenantId: tenant, code: roleCode, name: roleCode },
      });
      await owner.rolePermission.createMany({
        data: codes.map((c) => ({
          tenantId: tenant,
          roleId: role.id,
          permissionId: permissions.get(c)!,
        })),
      });
      return role.id;
    };
    return {
      tenant,
      main: hospital.branches.find((b) => b.code === 'MAIN')!.id,
      east: hospital.branches.find((b) => b.code === 'EAST')!.id,
      roles: {
        superAdmin: superAdminRoleId,
        admin: branchAdminRoleId,
        manager: await custom('CUSTOM_MANAGER', ['user.read', 'user.write']),
        roleMaker: await custom('CUSTOM_ROLE_MAKER', ['role.read', 'role.write']),
        desk: await custom('CUSTOM_DESK', ['user.read']),
      },
    };
  }

  type PersonOptions = {
    active?: boolean;
    ownPassword?: boolean;
    branches?: Array<'main' | 'east'>;
    scope?: 'HOSPITAL' | 'BRANCH';
  };

  async function person(h: Hospital, roleId: string, options: PersonOptions = {}): Promise<string> {
    const { active = true, ownPassword = true, branches = ['main'] } = options;
    const n = ++seq;
    const user = await owner.user.create({
      data: {
        tenantId: h.tenant,
        code: `AR-${n}`,
        email: `ar${n}.${stamp}@account-rules.example.org`,
        displayName: `Person ${n}`,
        passwordHash: 'not-a-real-hash',
        mustChangePassword: !ownPassword,
        passwordChangedAt: ownPassword ? new Date() : null,
        isActive: active,
      },
    });
    for (const branch of branches) {
      await owner.userBranch.create({
        data: { tenantId: h.tenant, userId: user.id, branchId: h[branch] },
      });
    }
    await owner.roleAssignment.create({
      data: {
        tenantId: h.tenant,
        userId: user.id,
        roleId,
        scopeType: options.scope ?? (roleId === h.roles.superAdmin ? 'HOSPITAL' : 'BRANCH'),
      },
    });
    return user.id;
  }

  const assignmentOf = async (userId: string) =>
    owner.roleAssignment.findFirstOrThrow({ where: { userId, isActive: true } });
  const branchRowOf = async (userId: string) =>
    owner.userBranch.findFirstOrThrow({ where: { userId, isActive: true } });
  const userRow = (id: string) => owner.user.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    for (const code of [
      'user.read',
      'user.write',
      'role.read',
      'role.write',
      'patients.registry.read',
    ]) {
      const row = await owner.permission.findUniqueOrThrow({ where: { code } });
      permissions.set(code, row.id);
    }
  });

  afterAll(async () => {
    await owner.$disconnect();
    await app.$disconnect();
  });

  // --------------------------------------------------------------- step 5: protected people

  describe('a Super Admin and an Admin', () => {
    let h: Hospital;
    let superAdmin: string;
    let other: string;
    let admin: string;
    let manager: string;
    let roleMaker: string;
    let desk: string;

    beforeAll(async () => {
      h = await makeHospital('P');
      superAdmin = await person(h, h.roles.superAdmin);
      other = await person(h, h.roles.superAdmin);
      admin = await person(h, h.roles.admin);
      manager = await person(h, h.roles.manager);
      roleMaker = await person(h, h.roles.roleMaker);
      desk = await person(h, h.roles.desk);
    });

    const change = (actor: string | null, id: string, data: Record<string, unknown>) =>
      as(h.tenant, actor, (tx) => tx.user.update({ where: { id }, data }));

    const DETAILS: Array<[string, Record<string, unknown>]> = [
      ['name', { displayName: 'Changed' }],
      ['phone', { phone: '9000000001' }],
      ['email', { email: 'moved@account-rules.example.org' }],
      ['password', { passwordHash: 'another-hash' }],
      ['password flags', { mustChangePassword: true }],
      ['token number', { tokenVersion: { increment: 1 } }],
      ['staff code', { code: 'AR-MOVED' }],
      ['status', { isActive: false }],
    ];

    it.each(DETAILS)('another signed-in person cannot change the %s of one', async (_, data) => {
      const before = [await userRow(superAdmin), await userRow(admin)];
      for (const actor of [admin, manager, desk]) {
        await refusedAs('SUPER_ADMIN_PROTECTED', change(actor, superAdmin, data));
      }
      for (const actor of [manager, desk]) {
        await refusedAs('ADMIN_PROTECTED', change(actor, admin, data));
      }
      expect([await userRow(superAdmin), await userRow(admin)]).toEqual(before);
    });

    it('counts a custom role with user.write or role.write as an Admin', async () => {
      for (const target of [manager, roleMaker]) {
        await refusedAs('ADMIN_PROTECTED', change(admin, target, { email: 'x@y.example.org' }));
      }
    });

    it('nobody signed in changes password fields and the last sign-in only', async () => {
      for (const [, data] of DETAILS.filter(([name]) =>
        ['name', 'phone', 'email', 'staff code', 'status'].includes(name),
      )) {
        await refusedAs('SUPER_ADMIN_PROTECTED', change(null, superAdmin, data));
        await refusedAs('ADMIN_PROTECTED', change(null, admin, data));
      }
      // what reset and activation write
      await change(null, admin, {
        passwordHash: 'reset-hash',
        mustChangePassword: false,
        passwordChangedAt: new Date(),
        tokenVersion: { increment: 1 },
        lastLoginAt: new Date(),
      });
      expect((await userRow(admin)).passwordHash).toBe('reset-hash');
    });

    it('a person changes their own name, phone, email and password, never status or staff code', async () => {
      const me = await person(h, h.roles.admin);
      await change(me, me, {
        displayName: 'Own name',
        phone: '9000000002',
        email: `own.${stamp}@account-rules.example.org`,
        passwordHash: 'own-hash',
        passwordChangedAt: new Date(),
        tokenVersion: { increment: 1 },
        lastLoginAt: new Date(),
      });
      for (const data of [{ isActive: false }, { code: 'AR-ME' }]) {
        await refusedAs('ADMIN_PROTECTED', change(me, me, data));
      }
      // an older rule of the database holds this one
      await expect(change(me, me, { indigoHqUserId: 'x' })).rejects.toThrow(/Indigo flag/);
    });

    it('a Super Admin changes all of it; a switched-off one is no longer a Super Admin', async () => {
      const target = await person(h, h.roles.admin);
      await change(superAdmin, target, {
        displayName: 'By the Super Admin',
        email: `by.sa.${stamp}@account-rules.example.org`,
        isActive: false,
      });
      await change(superAdmin, other, { phone: '9000000003' });
      const gone = await person(h, h.roles.superAdmin, { active: false });
      await refusedAs('ADMIN_PROTECTED', change(gone, admin, { phone: '9000000004' }));
    });

    it('a Super Admin role that is off, or for branches only, gives no right', async () => {
      const demoted = await person(h, h.roles.superAdmin);
      await owner.roleAssignment.updateMany({
        where: { userId: demoted },
        data: { isActive: false },
      });
      const branchOnly = await person(h, h.roles.superAdmin, { scope: 'BRANCH' });
      for (const actor of [demoted, branchOnly]) {
        await refusedAs(
          'SUPER_ADMIN_PROTECTED',
          change(actor, superAdmin, { phone: '9000000005' }),
        );
        await refusedAs('ADMIN_PROTECTED', change(actor, admin, { phone: '9000000005' }));
      }
    });

    it('a switched-off Super Admin or Admin stays protected', async () => {
      for (const [roleId, reason] of [
        [h.roles.superAdmin, 'SUPER_ADMIN_PROTECTED'],
        [h.roles.admin, 'ADMIN_PROTECTED'],
      ] as const) {
        const off = await person(h, roleId, { active: false });
        const before = await userRow(off);
        for (const actor of [admin, null]) {
          await refusedAs(reason, change(actor, off, { isActive: true }));
          await refusedAs(reason, change(actor, off, { email: `off.${stamp}@example.org` }));
        }
        expect(await userRow(off)).toEqual(before);
      }
    });

    it('ordinary people are not judged', async () => {
      const target = await person(h, h.roles.desk);
      for (const actor of [admin, null]) {
        await change(actor, target, { displayName: 'Fine', isActive: false });
        await change(actor, target, { isActive: true });
      }
    });

    it('a person who was an Admin once is ordinary again when the role is off', async () => {
      const former = await person(h, h.roles.admin);
      await owner.roleAssignment.updateMany({
        where: { userId: former },
        data: { isActive: false },
      });
      await change(admin, former, { displayName: 'Former' });
    });

    it('only a Super Admin gives an Admin-level role', async () => {
      const target = await person(h, h.roles.desk);
      const give = (actor: string | null, roleId: string) =>
        as(h.tenant, actor, (tx) =>
          tx.roleAssignment.create({
            data: { tenantId: h.tenant, userId: target, roleId, scopeType: 'BRANCH' },
          }),
        );
      for (const role of [h.roles.superAdmin, h.roles.admin, h.roles.manager, h.roles.roleMaker]) {
        await refusedAs('ONLY_SUPER_ADMIN_MAKES_ADMIN', give(admin, role));
        await refusedAs('ONLY_SUPER_ADMIN_MAKES_ADMIN', give(null, role));
      }
      // an ordinary assignment cannot be turned into an Admin one either
      const mine = await assignmentOf(target);
      await refusedAs(
        'ONLY_SUPER_ADMIN_MAKES_ADMIN',
        as(h.tenant, admin, (tx) =>
          tx.roleAssignment.update({ where: { id: mine.id }, data: { roleId: h.roles.admin } }),
        ),
      );
      await give(admin, h.roles.desk);
      await give(superAdmin, h.roles.admin);
    });

    it('only a Super Admin changes the roles of a protected person', async () => {
      for (const [target, reason] of [
        [superAdmin, 'SUPER_ADMIN_PROTECTED'],
        [admin, 'ADMIN_PROTECTED'],
      ] as const) {
        const held = await assignmentOf(target);
        for (const actor of [manager, null]) {
          await refusedAs(
            reason,
            as(h.tenant, actor, (tx) =>
              tx.roleAssignment.update({ where: { id: held.id }, data: { isActive: false } }),
            ),
          );
          // an ordinary role on top, or the assignment moved to someone else
          await refusedAs(
            reason,
            as(h.tenant, actor, (tx) =>
              tx.roleAssignment.create({
                data: {
                  tenantId: h.tenant,
                  userId: target,
                  roleId: h.roles.desk,
                  scopeType: 'BRANCH',
                },
              }),
            ),
          );
          await refusedAs(
            reason,
            as(h.tenant, actor, (tx) =>
              tx.roleAssignment.update({ where: { id: held.id }, data: { userId: desk } }),
            ),
          );
        }
      }
    });

    it('only a Super Admin changes the branches of a protected person, also their own', async () => {
      const row = await branchRowOf(admin);
      const assignment = await assignmentOf(admin);
      for (const actor of [admin, manager, null]) {
        for (const write of [
          (tx: TenantTx) =>
            tx.userBranch.update({ where: { id: row.id }, data: { isActive: false } }),
          (tx: TenantTx) =>
            tx.userBranch.create({
              data: { tenantId: h.tenant, userId: admin, branchId: h.east },
            }),
          (tx: TenantTx) =>
            tx.roleAssignmentBranch.create({
              data: { tenantId: h.tenant, assignmentId: assignment.id, branchId: h.east },
            }),
        ]) {
          await refusedAs('ADMIN_PROTECTED', as(h.tenant, actor, write));
        }
      }
      await as(h.tenant, superAdmin, (tx) =>
        tx.roleAssignmentBranch.create({
          data: { tenantId: h.tenant, assignmentId: assignment.id, branchId: h.main },
        }),
      );
      for (const actor of [admin, manager, null]) {
        await refusedAs(
          'ADMIN_PROTECTED',
          as(h.tenant, actor, (tx) =>
            tx.roleAssignmentBranch.updateMany({
              where: { assignmentId: assignment.id },
              data: { isActive: false },
            }),
          ),
        );
      }
    });

    it('the branches of an ordinary person stay open', async () => {
      const target = await person(h, h.roles.desk);
      const held = await assignmentOf(target);
      await as(h.tenant, admin, async (tx) => {
        await tx.userBranch.create({
          data: { tenantId: h.tenant, userId: target, branchId: h.east },
        });
        await tx.roleAssignmentBranch.create({
          data: { tenantId: h.tenant, assignmentId: held.id, branchId: h.east },
        });
        await tx.roleAssignmentBranch.updateMany({
          where: { assignmentId: held.id, branchId: h.east },
          data: { isActive: false },
        });
        await tx.userBranch.updateMany({
          where: { userId: target, branchId: h.east },
          data: { isActive: false },
        });
      });
    });

    it('a new account is made by anyone, as an upload does with nobody signed in', async () => {
      for (const actor of [admin, null]) {
        const n = ++seq;
        await as(h.tenant, actor, async (tx) => {
          const user = await tx.user.create({
            data: {
              tenantId: h.tenant,
              code: `AR-${n}`,
              email: `new${n}.${stamp}@account-rules.example.org`,
              displayName: 'New person',
              passwordHash: 'x',
            },
          });
          await tx.userBranch.create({
            data: { tenantId: h.tenant, userId: user.id, branchId: h.main },
          });
          const assignment = await tx.roleAssignment.create({
            data: {
              tenantId: h.tenant,
              userId: user.id,
              roleId: h.roles.desk,
              scopeType: 'BRANCH',
            },
          });
          await tx.roleAssignmentBranch.create({
            data: { tenantId: h.tenant, assignmentId: assignment.id, branchId: h.main },
          });
        });
      }
    });

    it('only a Super Admin makes, changes or switches an Admin-level role', async () => {
      const rows = await owner.rolePermission.findMany({ where: { roleId: h.roles.manager } });
      const userWrite = rows.find((r) => r.permissionId === permissions.get('user.write'))!;
      for (const actor of [admin, manager, roleMaker, null]) {
        for (const write of [
          (tx: TenantTx) => tx.role.update({ where: { id: h.roles.manager }, data: { name: 'X' } }),
          (tx: TenantTx) =>
            tx.role.update({ where: { id: h.roles.manager }, data: { isActive: false } }),
          // stripping the code, which would make its holders ordinary
          (tx: TenantTx) =>
            tx.rolePermission.update({ where: { id: userWrite.id }, data: { isActive: false } }),
          (tx: TenantTx) =>
            tx.rolePermission.create({
              data: {
                tenantId: h.tenant,
                roleId: h.roles.manager,
                permissionId: permissions.get('patients.registry.read')!,
              },
            }),
        ]) {
          await refusedAs('ADMIN_ROLE_PROTECTED', as(h.tenant, actor, write));
        }
        for (const code of ['user.write', 'role.write']) {
          await refusedAs(
            'ONLY_SUPER_ADMIN_MAKES_ADMIN',
            as(h.tenant, actor, (tx) =>
              tx.rolePermission.create({
                data: {
                  tenantId: h.tenant,
                  roleId: h.roles.desk,
                  permissionId: permissions.get(code)!,
                },
              }),
            ),
          );
        }
      }
      await as(h.tenant, superAdmin, (tx) =>
        tx.role.update({ where: { id: h.roles.manager }, data: { description: 'by the SA' } }),
      );
    });

    it('an Admin code that was switched off cannot be switched on again, and ordinary roles stay open', async () => {
      const role = await owner.role.create({
        data: { tenantId: h.tenant, code: 'CUSTOM_OLD', name: 'Old' },
      });
      const off = await owner.rolePermission.create({
        data: {
          tenantId: h.tenant,
          roleId: role.id,
          permissionId: permissions.get('user.write')!,
          isActive: false,
        },
      });
      await refusedAs(
        'ONLY_SUPER_ADMIN_MAKES_ADMIN',
        as(h.tenant, admin, (tx) =>
          tx.rolePermission.update({ where: { id: off.id }, data: { isActive: true } }),
        ),
      );
      await as(h.tenant, admin, async (tx) => {
        const made = await tx.role.create({
          data: { tenantId: h.tenant, code: 'CUSTOM_NEW', name: 'New' },
        });
        const row = await tx.rolePermission.create({
          data: {
            tenantId: h.tenant,
            roleId: made.id,
            permissionId: permissions.get('patients.registry.read')!,
          },
        });
        await tx.rolePermission.update({ where: { id: row.id }, data: { isActive: false } });
        await tx.role.update({ where: { id: made.id }, data: { name: 'Newer', isActive: false } });
      });
    });

    it('an existing permission row cannot be turned into an Admin code or moved off a role', async () => {
      const role = await owner.role.create({
        data: { tenantId: h.tenant, code: 'CUSTOM_SWAP', name: 'Swap' },
      });
      const row = await owner.rolePermission.create({
        data: {
          tenantId: h.tenant,
          roleId: role.id,
          permissionId: permissions.get('patients.registry.read')!,
        },
      });
      await refusedAs(
        'ONLY_SUPER_ADMIN_MAKES_ADMIN',
        as(h.tenant, admin, (tx) =>
          tx.rolePermission.update({
            where: { id: row.id },
            data: { permissionId: permissions.get('user.write')! },
          }),
        ),
      );
      const held = await owner.rolePermission.findFirstOrThrow({
        where: { roleId: h.roles.manager, permissionId: permissions.get('user.write')! },
      });
      await refusedAs(
        'ADMIN_ROLE_PROTECTED',
        as(h.tenant, admin, (tx) =>
          tx.rolePermission.update({ where: { id: held.id }, data: { roleId: role.id } }),
        ),
      );
    });

    /** Each makes an ordinary row, then gives the write that moves it onto something protected. */
    const MOVE_ONTO: Array<[string, string, () => Promise<(tx: TenantTx) => Promise<unknown>>]> = [
      [
        'a branch row onto an Admin',
        'ADMIN_PROTECTED',
        async () => {
          const to = await person(h, h.roles.admin);
          const row = await branchRowOf(await person(h, h.roles.desk, { branches: ['east'] }));
          return (tx) => tx.userBranch.update({ where: { id: row.id }, data: { userId: to } });
        },
      ],
      [
        "an assignment's branch onto an Admin's assignment",
        'ADMIN_PROTECTED',
        async () => {
          const to = await assignmentOf(await person(h, h.roles.admin));
          const from = await assignmentOf(await person(h, h.roles.desk));
          const row = await owner.roleAssignmentBranch.create({
            data: { tenantId: h.tenant, assignmentId: from.id, branchId: h.east },
          });
          return (tx) =>
            tx.roleAssignmentBranch.update({
              where: { id: row.id },
              data: { assignmentId: to.id },
            });
        },
      ],
      [
        'a role assignment onto an Admin',
        'ADMIN_PROTECTED',
        async () => {
          const to = await person(h, h.roles.admin);
          const row = await assignmentOf(await person(h, h.roles.desk));
          return (tx) => tx.roleAssignment.update({ where: { id: row.id }, data: { userId: to } });
        },
      ],
      [
        'a permission row onto an Admin role',
        'ADMIN_ROLE_PROTECTED',
        async () => {
          const code = `CUSTOM_MOVE_${++seq}`;
          const role = await owner.role.create({
            data: { tenantId: h.tenant, code, name: code },
          });
          // a permission the manager role does not hold
          const row = await owner.rolePermission.create({
            data: {
              tenantId: h.tenant,
              roleId: role.id,
              permissionId: permissions.get('patients.registry.read')!,
            },
          });
          return (tx) =>
            tx.rolePermission.update({ where: { id: row.id }, data: { roleId: h.roles.manager } });
        },
      ],
    ];

    it.each(MOVE_ONTO)('an ordinary row cannot be moved: %s', async (_, reason, prepare) => {
      const write = await prepare();
      for (const actor of [admin, null]) {
        await refusedAs(reason, as(h.tenant, actor, write));
      }
    });

    /** Each makes an Admin's row, then gives the write that moves it to an ordinary person. */
    const MOVE_OFF: Array<[string, () => Promise<(tx: TenantTx) => Promise<unknown>>]> = [
      [
        "an Admin's branch row to a desk person",
        async () => {
          const row = await branchRowOf(await person(h, h.roles.admin));
          // no branch of their own, so that only the rule stands in the way
          const to = await person(h, h.roles.desk, { branches: [] });
          return (tx) => tx.userBranch.update({ where: { id: row.id }, data: { userId: to } });
        },
      ],
      [
        "a branch of an Admin's assignment to a desk assignment",
        async () => {
          const from = await assignmentOf(await person(h, h.roles.admin));
          const to = await assignmentOf(await person(h, h.roles.desk));
          const row = await owner.roleAssignmentBranch.create({
            data: { tenantId: h.tenant, assignmentId: from.id, branchId: h.east },
          });
          return (tx) =>
            tx.roleAssignmentBranch.update({
              where: { id: row.id },
              data: { assignmentId: to.id },
            });
        },
      ],
    ];

    it.each(MOVE_OFF)("an Admin's row cannot be moved away: %s", async (_, prepare) => {
      const write = await prepare();
      for (const actor of [admin, null]) {
        await refusedAs('ADMIN_PROTECTED', as(h.tenant, actor, write));
      }
    });

    it('refuses a role made with the code of a ready-made role', async () => {
      const bare = await owner.hospital.create({
        data: { code: `ARD_BARE_${stamp}`, name: 'Account rules bare', isTest: true },
      });
      const someone = await owner.user.create({
        data: {
          tenantId: bare.id,
          code: 'AR-B',
          email: `bare.${stamp}@account-rules.example.org`,
          displayName: 'Bare',
          passwordHash: 'x',
        },
      });
      await refusedAs(
        'ONLY_SUPER_ADMIN_MAKES_ADMIN',
        as(bare.id, someone.id, (tx) =>
          tx.role.create({ data: { tenantId: bare.id, code: 'SUPER_ADMIN', name: 'Forged' } }),
        ),
      );
    });

    it('a hospital with no Super Admin yet is set up with nobody signed in, as onboarding does', async () => {
      const fresh = await owner.hospital.create({
        data: { code: `ARD_NEW_${stamp}`, name: 'Account rules new', isTest: true },
      });
      await as(fresh.id, null, (tx) =>
        ensureSystemRolesForTenant(tx as unknown as typeof owner, fresh.id),
      );
      const roles = await owner.role.findMany({
        where: { tenantId: fresh.id },
        include: { permissions: true },
      });
      expect(roles.map((r) => r.code).sort()).toEqual(['BRANCH_ADMIN', 'SUPER_ADMIN']);
      expect(roles.every((r) => r.permissions.length > 0)).toBe(true);
    });

    it('once it has one, nobody signed in cannot touch the ready-made roles', async () => {
      await refusedAs(
        'ADMIN_ROLE_PROTECTED',
        as(h.tenant, null, (tx) =>
          tx.rolePermission.updateMany({
            where: { roleId: h.roles.superAdmin },
            data: { isActive: false },
          }),
        ),
      );
    });

    it('the ready-made roles keep their code, system flag and stay on, for a Super Admin too', async () => {
      for (const actor of [superAdmin, admin]) {
        for (const write of [
          { data: { code: 'RENAMED' } },
          { data: { isSystem: false } },
          { data: { isActive: false } },
        ]) {
          const error = as(h.tenant, actor, (tx) =>
            tx.role.update({ where: { id: h.roles.superAdmin }, ...write }),
          );
          await expect(error).rejects.toMatchObject({ status: 409 });
        }
      }
      await refusedAs(
        'SYSTEM_ROLE',
        as(h.tenant, superAdmin, (tx) =>
          tx.role.update({ where: { id: h.roles.admin }, data: { code: 'RENAMED' } }),
        ),
      );
      await refusedAs(
        'SYSTEM_ROLE',
        as(h.tenant, superAdmin, (tx) =>
          tx.role.update({ where: { id: h.roles.desk }, data: { isSystem: true } }),
        ),
      );
      // the name is not frozen here
      await as(h.tenant, superAdmin, (tx) =>
        tx.role.update({ where: { id: h.roles.admin }, data: { name: 'Admin' } }),
      );
    });

    it('the owner login is not judged: it stays the recovery door', async () => {
      const lone = await makeHospital('OWNER');
      const only = await person(lone, lone.roles.superAdmin);
      await owner.user.update({ where: { id: only }, data: { isActive: false, email: 'o@x.in' } });
      await owner.roleAssignment.updateMany({ where: { userId: only }, data: { isActive: false } });
      await owner.userBranch.updateMany({ where: { userId: only }, data: { isActive: false } });
      await owner.role.update({ where: { id: lone.roles.superAdmin }, data: { isActive: false } });
      expect((await userRow(only)).isActive).toBe(false);
    });

    it('leaves nothing waiting after an owner write, so a migration can alter the table', async () => {
      const lone = await makeHospital('ALTER');
      const only = await person(lone, lone.roles.superAdmin);
      const client = createPgClient('owner');
      await client.connect();
      try {
        await client.query('BEGIN');
        await client.query('UPDATE users SET is_active = false WHERE id = $1', [only]);
        await client.query('UPDATE user_branches SET is_active = false WHERE user_id = $1', [only]);
        await client.query('UPDATE role_assignments SET is_active = false WHERE user_id = $1', [
          only,
        ]);
        // refused with "pending trigger events" if the deferred check was queued for this login
        await client.query('ALTER TABLE users ENABLE TRIGGER users_keep_one_super_admin');
        await client.query('ALTER TABLE user_branches ENABLE TRIGGER USER');
        await client.query('ALTER TABLE role_assignments ENABLE TRIGGER USER');
      } finally {
        await client.query('ROLLBACK');
        await client.end();
      }
    });
  });

  // --------------------------------------------------------------- step 5: who counts as an Admin

  const switchOffCode = async (roleId: string, code: string) => {
    const { count } = await owner.rolePermission.updateMany({
      where: { roleId, permissionId: permissions.get(code)! },
      data: { isActive: false },
    });
    expect(count).toBe(1);
  };

  /** A role, and whether it makes an Admin. Run against the API and the database. */
  const ADMIN_ROLES: Array<[string, boolean, (h: Hospital) => Promise<string>]> = [
    ['the ready-made Admin role', true, async (h) => h.roles.admin],
    [
      'the ready-made Admin role with user.write switched off',
      true,
      async (h) => {
        await switchOffCode(h.roles.admin, 'user.write');
        return h.roles.admin;
      },
    ],
    ['a custom role with user.write', true, async (h) => h.roles.manager],
    ['a custom role with role.write', true, async (h) => h.roles.roleMaker],
    [
      'a custom role whose user.write is switched off',
      false,
      async (h) => {
        await switchOffCode(h.roles.manager, 'user.write');
        return h.roles.manager;
      },
    ],
    [
      'a custom role whose role.write is switched off',
      false,
      async (h) => {
        await switchOffCode(h.roles.roleMaker, 'role.write');
        return h.roles.roleMaker;
      },
    ],
    ['an ordinary custom role', false, async (h) => h.roles.desk],
  ];

  it.each(ADMIN_ROLES)(
    'the API and the database agree who is an Admin: %s',
    async (_, isAdmin, make) => {
      const h = await makeHospital('WHO');
      // the actor first: switching a code off does not stop the ready-made Admin role being one
      const actor = await person(h, h.roles.admin);
      const roleId = await make(h);
      const holder = await person(h, roleId);
      const target = await person(h, h.roles.desk);
      const row = await as(h.tenant, actor, (tx) =>
        tx.user.findUniqueOrThrow({ where: { id: holder }, include: USER_INCLUDE }),
      );
      expect(levelOfUser(row)).toBe(isAdmin ? 'ADMIN' : 'STAFF');

      const apiGives = () =>
        as(h.tenant, actor, (tx) =>
          guardRoles(tx, { tenantId: h.tenant, userId: actor }, { actorIsSuperAdmin: false }, [
            roleId,
          ]),
        );
      const databaseGives = () =>
        as(h.tenant, actor, (tx) =>
          tx.roleAssignment.create({
            data: { tenantId: h.tenant, userId: target, roleId, scopeType: 'BRANCH' },
          }),
        );
      const databaseChanges = () =>
        as(h.tenant, actor, (tx) =>
          tx.user.update({ where: { id: holder }, data: { displayName: 'Changed' } }),
        );
      if (isAdmin) {
        await refusedAs('ONLY_SUPER_ADMIN_MAKES_ADMIN', apiGives());
        await refusedAs('ONLY_SUPER_ADMIN_MAKES_ADMIN', databaseGives());
        await refusedAs('ADMIN_PROTECTED', databaseChanges());
      } else {
        await apiGives();
        await databaseGives();
        await databaseChanges();
      }
    },
  );

  // ------------------------------------------------------------- step 4: the last Super Admin

  type Write = (tx: TenantTx, userId: string) => Promise<unknown>;
  const just = (write: Write) => async () => write;
  /** Someone who cannot sign in, so a row handed to them leaves the count unmet. */
  const cannotSignIn = (h: Hospital) =>
    person(h, h.roles.desk, { ownPassword: false, branches: [] });

  /** The ways a Super Admin can be taken away, each one write of the application. */
  const TAKE_AWAY: Array<[string, (h: Hospital) => Promise<Write>]> = [
    [
      'switched off',
      just((tx, id) => tx.user.update({ where: { id }, data: { isActive: false } })),
    ],
    [
      'password taken away',
      just((tx, id) => tx.user.update({ where: { id }, data: { passwordChangedAt: null } })),
    ],
    [
      'role switched off',
      just((tx, id) =>
        tx.roleAssignment.updateMany({ where: { userId: id }, data: { isActive: false } }),
      ),
    ],
    [
      'role narrowed to branches',
      just((tx, id) =>
        tx.roleAssignment.updateMany({ where: { userId: id }, data: { scopeType: 'BRANCH' } }),
      ),
    ],
    [
      'role changed to another one',
      async (h) => (tx, id) =>
        tx.roleAssignment.updateMany({ where: { userId: id }, data: { roleId: h.roles.desk } }),
    ],
    [
      'role handed to someone else',
      async (h) => {
        const to = await cannotSignIn(h);
        return (tx, id) =>
          tx.roleAssignment.updateMany({ where: { userId: id }, data: { userId: to } });
      },
    ],
    [
      'branch switched off',
      just((tx, id) =>
        tx.userBranch.updateMany({ where: { userId: id }, data: { isActive: false } }),
      ),
    ],
    [
      'branch changed to a closed one',
      async (h) => {
        await owner.branch.update({ where: { id: h.east }, data: { isActive: false } });
        return (tx, id) =>
          tx.userBranch.updateMany({ where: { userId: id }, data: { branchId: h.east } });
      },
    ],
    [
      'branch handed to someone else',
      async (h) => {
        const to = await cannotSignIn(h);
        return (tx, id) =>
          tx.userBranch.updateMany({ where: { userId: id }, data: { userId: to } });
      },
    ],
  ];

  describe('the last Super Admin', () => {
    it.each(TAKE_AWAY)('cannot be %s, and nothing changes', async (_, prepare) => {
      const h = await makeHospital('LAST');
      const only = await person(h, h.roles.superAdmin);
      const write = await prepare(h);
      const snapshot = async () => ({
        user: await userRow(only),
        roles: await owner.roleAssignment.findMany({ where: { userId: only } }),
        branches: await owner.userBranch.findMany({ where: { userId: only } }),
      });
      const before = await snapshot();
      await refusedAs(
        'LAST_SUPER_ADMIN',
        as(h.tenant, only, (tx) => write(tx, only)),
      );
      expect(await snapshot()).toEqual(before);
    });

    it.each(TAKE_AWAY)('one of two can be %s', async (_, prepare) => {
      const h = await makeHospital('TWO');
      const actor = await person(h, h.roles.superAdmin);
      const second = await person(h, h.roles.superAdmin);
      const write = await prepare(h);
      await as(h.tenant, actor, (tx) => write(tx, second));
    });

    it('roles and branches taken off and put back in one save are judged at the end', async () => {
      const h = await makeHospital('REWRITE');
      const only = await person(h, h.roles.superAdmin);
      // a Super Admin who does not count, so that the only one who does can be rewritten
      const actor = await person(h, h.roles.superAdmin, { ownPassword: false });
      await as(h.tenant, actor, async (tx) => {
        await tx.roleAssignment.updateMany({ where: { userId: only }, data: { isActive: false } });
        await tx.userBranch.updateMany({ where: { userId: only }, data: { isActive: false } });
        await tx.userBranch.create({
          data: { tenantId: h.tenant, userId: only, branchId: h.east },
        });
        await tx.roleAssignment.create({
          data: {
            tenantId: h.tenant,
            userId: only,
            roleId: h.roles.superAdmin,
            scopeType: 'HOSPITAL',
          },
        });
      });
    });

    it('sign-in, a new password and new people are never counted', async () => {
      const h = await makeHospital('QUIET');
      const invited = await person(h, h.roles.superAdmin, { ownPassword: false });
      // no Super Admin of this hospital can sign in yet, and none of these takes one away
      await as(h.tenant, invited, (tx) =>
        tx.user.update({
          where: { id: invited },
          data: { lastLoginAt: new Date(), passwordHash: 'own', tokenVersion: { increment: 1 } },
        }),
      );
      const ordinary = await person(h, h.roles.desk);
      await as(h.tenant, null, (tx) =>
        tx.user.update({ where: { id: ordinary }, data: { isActive: false } }),
      );
    });

    /** Who else is a Super Admin, and whether they count. Run against the API and the database. */
    const OTHERS: Array<[string, boolean, (h: Hospital) => Promise<unknown>]> = [
      ['another who can sign in', true, (h) => person(h, h.roles.superAdmin)],
      ['nobody', false, async () => undefined],
      ['one switched off', false, (h) => person(h, h.roles.superAdmin, { active: false })],
      [
        'one who never set a password',
        false,
        (h) => person(h, h.roles.superAdmin, { ownPassword: false }),
      ],
      ['one with no branch', false, (h) => person(h, h.roles.superAdmin, { branches: [] })],
      [
        'one whose only branch is closed',
        false,
        async (h) => {
          await person(h, h.roles.superAdmin, { branches: ['east'] });
          await owner.branch.update({ where: { id: h.east }, data: { isActive: false } });
        },
      ],
      [
        'one with the role for branches only',
        false,
        (h) => person(h, h.roles.superAdmin, { scope: 'BRANCH' }),
      ],
      ['an Admin', false, (h) => person(h, h.roles.admin)],
    ];

    it.each(OTHERS)('the API and the database agree: %s', async (_, counts, make) => {
      const h = await makeHospital('AGREE');
      const target = await person(h, h.roles.superAdmin);
      await make(h);
      const api = () =>
        as(h.tenant, target, (tx) => requireAnotherSuperAdmin(tx, h.tenant, target));
      const database = () =>
        as(h.tenant, target, (tx) =>
          tx.user.update({ where: { id: target }, data: { isActive: false } }),
        );
      if (counts) {
        await api();
        await database();
      } else {
        await refusedAs('LAST_SUPER_ADMIN', api());
        await refusedAs('LAST_SUPER_ADMIN', database());
      }
    });

    // ---- two connections: what the lock is for

    async function open(tenant: string, actor: string, isolation = 'READ COMMITTED') {
      const client = createPgClient('app');
      await client.connect();
      await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
      await client.query(
        `SELECT set_config('app.tenant_id', $1, true), set_config('app.actor_user_id', $2, true)`,
        [tenant, actor],
      );
      return client;
    }
    const switchOff = (client: Client, id: string) =>
      client.query('UPDATE users SET is_active = false WHERE id = $1', [id]);
    const activeSuperAdmins = async (ids: string[]) =>
      owner.user.count({ where: { id: { in: ids }, isActive: true } });

    it('two Super Admins switching each other off at once leave one', async () => {
      const h = await makeHospital('RACE');
      const one = await person(h, h.roles.superAdmin);
      const two = await person(h, h.roles.superAdmin);
      const first = await open(h.tenant, one);
      const second = await open(h.tenant, two);
      try {
        // the check at once instead of at COMMIT, so the order of the two is fixed
        await first.query('SET CONSTRAINTS ALL IMMEDIATE');
        await second.query('SET CONSTRAINTS ALL IMMEDIATE');
        await switchOff(first, two);
        let settled = false;
        const waiting = switchOff(second, one).then(
          () => null,
          (e: Error) => e,
        );
        void waiting.then(() => (settled = true));
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(settled).toBe(false); // waits for the hospital's lock
        await first.query('COMMIT');
        expect((await waiting)?.message).toBe('HOSPIGO_RULE:LAST_SUPER_ADMIN');
        await second.query('ROLLBACK');
      } finally {
        await first.end();
        await second.end();
      }
      expect(await activeSuperAdmins([one, two])).toBe(1);
    });

    it('two COMMITs at the same moment leave one', async () => {
      const h = await makeHospital('COMMIT');
      const one = await person(h, h.roles.superAdmin);
      const two = await person(h, h.roles.superAdmin);
      const first = await open(h.tenant, one);
      const second = await open(h.tenant, two);
      try {
        await switchOff(first, two);
        await switchOff(second, one);
        const results = await Promise.allSettled([first.query('COMMIT'), second.query('COMMIT')]);
        expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      } finally {
        await first.end();
        await second.end();
      }
      expect(await activeSuperAdmins([one, two])).toBe(1);
    });

    it.each(['REPEATABLE READ', 'SERIALIZABLE'])(
      'refuses to count under %s isolation',
      async (isolation) => {
        const h = await makeHospital('ISO');
        const one = await person(h, h.roles.superAdmin);
        const two = await person(h, h.roles.superAdmin);
        const client = await open(h.tenant, one, isolation);
        try {
          await switchOff(client, two);
          await expect(client.query('COMMIT')).rejects.toThrow('HOSPIGO_RULE:TRY_AGAIN');
        } finally {
          await client.end();
        }
        expect(await activeSuperAdmins([one, two])).toBe(2);
      },
    );

    it('takes the same lock as the API', async () => {
      const h = await makeHospital('LOCK');
      const one = await person(h, h.roles.superAdmin);
      const two = await person(h, h.roles.superAdmin);
      const holder = createPgClient('app');
      const writer = await open(h.tenant, one);
      await holder.connect();
      try {
        await holder.query('BEGIN');
        // lockStaff of account-guard.ts
        await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `staff|${h.tenant}`,
        ]);
        await switchOff(writer, two);
        let done = false;
        const commit = writer.query('COMMIT').then(() => (done = true));
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(done).toBe(false);
        await holder.query('COMMIT');
        await commit;
      } finally {
        await holder.end();
        await writer.end();
      }
    });
  });

  // the rules judge INSERT and UPDATE only: a delete right given back later needs delete rules too
  it('the application has no right to delete an account row', async () => {
    for (const table of [
      'users',
      'user_branches',
      'roles',
      'role_permissions',
      'role_assignments',
      'role_assignment_branches',
    ]) {
      const [row] = await app.$queryRaw<Array<{ ok: boolean }>>`
        SELECT has_table_privilege(current_user, ${table}, 'DELETE') AS ok`;
      expect([table, row!.ok]).toEqual([table, false]);
    }
  });

  // ------------------------------------------------------------------------- the Indigo door

  it('the Indigo functions still make the first Super Admin and reset one, with the rules on', async () => {
    const hospital = await owner.hospital.create({
      data: {
        code: `ARD_HQ_${stamp}`,
        name: 'Account rules HQ',
        isTest: true,
        status: 'ACTIVE',
        branches: {
          create: { code: 'MAIN', name: 'Main', isMain: true, accessCode: `ard-hq-${stamp}` },
        },
      },
    });
    await as(hospital.id, null, (tx) =>
      ensureSystemRolesForTenant(tx as unknown as typeof owner, hospital.id),
    );
    const hq = createPgClient('hq');
    await hq.connect();
    try {
      const made = await hq.query<{ id: string }>(
        'SELECT hq_create_first_superadmin($1, $2, $3, $4, $5) AS id',
        [hospital.id, 'SA-ARD', `first.${stamp}@account-rules.example.org`, 'First One', 'hash'],
      );
      const id = made.rows[0]!.id;
      const reset = await hq.query<{ ok: boolean }>(
        'SELECT hq_reset_superadmin($1, $2, $3) AS ok',
        [hospital.id, id, 'new-hash'],
      );
      expect(reset.rows[0]!.ok).toBe(true);
      expect((await userRow(id)).passwordHash).toBe('new-hash');
    } finally {
      await hq.end();
    }
  });
});
