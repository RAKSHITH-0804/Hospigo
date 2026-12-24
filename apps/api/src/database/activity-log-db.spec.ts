import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { ensureSystemRolesForTenant } from '../../prisma/seeds/reference';
import { actionTypeOf } from '../modules/activity/activity.config';
import { createOwnerPrisma, createPgClient, requireTestDatabaseUrl } from './db-test.util';

loadEnv({ path: path.resolve(process.cwd(), '../../.env') });
loadEnv({ path: path.resolve(process.cwd(), '.env') });

describe('activity log: columns, trigger, label check, append-only (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(60_000);

  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let tenant = '';
  let branch = '';
  let user = '';
  let superAdminRole = '';
  let adminRole = '';

  beforeAll(async () => {
    const hospital = await owner.hospital.create({
      data: {
        code: `ACT_${stamp}`,
        name: 'Activity Log Hospital',
        isTest: true,
        branches: {
          create: [{ code: 'MAIN', name: 'Main', isMain: true, accessCode: `act-${stamp}` }],
        },
      },
      include: { branches: true },
    });
    tenant = hospital.id;
    branch = hospital.branches[0]!.id;
    const roles = await ensureSystemRolesForTenant(owner, tenant);
    superAdminRole = roles.superAdminRoleId;
    adminRole = roles.branchAdminRoleId;
    user = (
      await owner.user.create({
        data: {
          tenantId: tenant,
          code: `ACT${stamp}`.slice(0, 40),
          email: `act_${stamp}@example.test`,
          displayName: 'Meera Nair',
          passwordHash: 'x',
        },
      })
    ).id;
    await owner.userBranch.create({ data: { tenantId: tenant, userId: user, branchId: branch } });
    await owner.roleAssignment.create({
      data: { tenantId: tenant, userId: user, roleId: superAdminRole, scopeType: 'HOSPITAL' },
    });
  });

  afterAll(async () => {
    await owner.$disconnect();
  });

  async function insertAsApp(
    sql: string,
    params: unknown[],
    settings: { request?: string; module?: string } = {},
  ) {
    const c = createPgClient('app');
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query(
        `SELECT set_config('app.tenant_id', $1, true), set_config('app.request_id', $2, true),
                set_config('app.activity_module', $3, true)`,
        [tenant, settings.request ?? '', settings.module ?? ''],
      );
      const result = await c.query(sql, params);
      await c.query('COMMIT');
      return result;
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      await c.end();
    }
  }
  const insertSql = `INSERT INTO audit_logs (id, tenant_id, actor_user_id, branch_id, action, entity_type, entity_label)
                     VALUES ($1, $2, $3, $4, $5, 'PATIENT', $6) RETURNING *`;

  it('the trigger stamps who (name and role), the request, the module and the action type', async () => {
    const res = await insertAsApp(
      insertSql,
      [`a1_${stamp}`, tenant, user, branch, 'STAFF_DEACTIVATE', '2627/00418'],
      { request: 'req-1', module: 'OPD' },
    );
    const row = res.rows[0];
    expect(row.actor_name).toBe('Meera Nair');
    expect(row.actor_role).toBe('SUPER_ADMIN');
    expect(row.module).toBe('OPD');
    expect(row.request_id).toBe('req-1');
    expect(row.action_type).toBe('DELETE');
    expect(row.result).toBe('SUCCESS');
    expect(row.source).toBe('EXPLICIT');
    expect(row.entity_label).toBe('2627/00418');
  });

  it('what the code gives wins; a line without a person is still complete', async () => {
    const res = await insertAsApp(
      `INSERT INTO audit_logs (id, tenant_id, action, entity_type, actor_name, action_type, result, status_code, source)
       VALUES ($1, $2, 'LOGIN_FAILED', 'SESSION', 'Unknown', 'LOGIN', 'FAILURE', 401, 'AUTH') RETURNING *`,
      [`a2_${stamp}`, tenant],
    );
    expect(res.rows[0]).toMatchObject({
      actor_name: 'Unknown',
      actor_role: null,
      action_type: 'LOGIN',
      result: 'FAILURE',
      status_code: 401,
      source: 'AUTH',
    });
    const typed = await insertAsApp(
      `INSERT INTO audit_logs (id, tenant_id, action, entity_type) VALUES ($1, $2, $3, 'X') RETURNING action_type`,
      [`a3_${stamp}`, tenant, 'PHARMACY_BILL_PRINT'],
    );
    expect(typed.rows[0].action_type).toBe('PRINT');
  });

  it('the database trigger and the code give the same kind to the same words', async () => {
    const samples = [
      'AUTH_LOGIN_SUCCESS',
      'AUTH_LOGOUT',
      'AUTH_PASSWORD_CHANGE',
      'AUTH_REFRESH_FAILED',
      'STAFF_DEACTIVATE',
      'STAFF_CHANGE',
      'PHARMACY_BILL_PRINT',
      'IMPORT_BATCH_APPLY',
      'RADIOLOGY_REPORT_UPLOAD',
      'PATIENT_REGISTER',
      'PATIENT_VIEW',
      'HQ_EMPLOYEE_PERMISSIONS_SET',
      'ROLE_CREATE',
      'REPORT_EXPORT',
      'BILL_DOWNLOAD',
      'SETTINGS_SOMETHING',
      'IMPORTANT_THING',
    ];
    for (const [i, action] of samples.entries()) {
      const res = await insertAsApp(
        `INSERT INTO audit_logs (id, tenant_id, action, entity_type) VALUES ($1, $2, $3, 'X') RETURNING action_type`,
        [`p_${stamp}_${i}`, tenant, action],
      );
      expect([action, res.rows[0].action_type]).toEqual([action, actionTypeOf(action)]);
    }
    // whole words only: "settings" is not "set", "important" is not "import"
    expect(actionTypeOf('SETTINGS_SOMETHING')).toBe('OTHER');
    expect(actionTypeOf('IMPORTANT_THING')).toBe('OTHER');
    expect(actionTypeOf('/settings/probe/ok', 'POST')).toBe('CREATE');
  });

  it('a sign-in line written outside any route still belongs to the AUTH module', async () => {
    const res = await insertAsApp(
      `INSERT INTO audit_logs (id, tenant_id, action, entity_type) VALUES ($1, $2, 'AUTH_LOGIN_SUCCESS', 'auth') RETURNING module, action_type`,
      [`m_${stamp}`, tenant],
    );
    expect(res.rows[0]).toEqual({ module: 'AUTH', action_type: 'LOGIN' });
  });

  it('a record label is a code, never text (a database check)', async () => {
    for (const bad of ['Asha Rao', 'fever and cough', 'x'.repeat(61), '12/34 <b>', '']) {
      await expect(
        insertAsApp(insertSql, [
          `b_${stamp}_${bad.length}`,
          tenant,
          user,
          branch,
          'PATIENT_VIEW',
          bad,
        ]),
      ).rejects.toThrow(/audit_logs_label_chk/);
    }
    for (const good of ['2627/00418', 'OPD-2627-0001', 'RX_12.3-A']) {
      await insertAsApp(insertSql, [`g_${stamp}_${good}`, tenant, user, branch, 'BILL_VIEW', good]);
    }
    await expect(
      insertAsApp(
        `INSERT INTO audit_logs (id, tenant_id, action, entity_type, result) VALUES ($1, $2, 'X', 'Y', 'MAYBE')`,
        [`r_${stamp}`, tenant],
      ),
    ).rejects.toThrow(/audit_logs_result_chk/);
  });

  it('stays append-only for every login, the new columns included', async () => {
    for (const role of ['app', 'owner'] as const) {
      const c = createPgClient(role);
      await c.connect();
      try {
        await c.query('BEGIN');
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
        await expect(
          c.query(`UPDATE audit_logs SET actor_name = 'Someone Else' WHERE tenant_id = $1`, [
            tenant,
          ]),
        ).rejects.toThrow();
      } finally {
        await c.query('ROLLBACK').catch(() => undefined);
        await c.end();
      }
    }
  });

  it('HQ lines: a failed sign-in with no HQ person is allowed; a known person is named by the trigger', async () => {
    const hq = createPgClient('hq');
    await hq.connect();
    try {
      const person = await owner.hqUser.create({
        data: {
          email: `act-hq-${stamp}@example.test`,
          displayName: 'Ravi Kulkarni',
          passwordHash: 'x',
          indigoRole: 'EMPLOYEE',
          mustChangePassword: false,
        },
      });
      const nobody = await hq.query(
        `INSERT INTO hq_activity_log (id, hq_user_id, action, entity_type, result, source, status_code)
         VALUES ($1, NULL, 'HQ_LOGIN_FAILED', 'SESSION', 'FAILURE', 'AUTH', 401) RETURNING *`,
        [`h1_${stamp}`],
      );
      expect(nobody.rows[0]).toMatchObject({
        hq_user_id: null,
        action_type: 'LOGIN',
        actor_name: null,
      });
      const named = await hq.query(
        `INSERT INTO hq_activity_log (id, hq_user_id, action, entity_type) VALUES ($1, $2, 'HQ_EMPLOYEE_PERMISSIONS_SET', 'EMPLOYEE') RETURNING *`,
        [`h2_${stamp}`, person.id],
      );
      expect(named.rows[0]).toMatchObject({
        actor_name: 'Ravi Kulkarni',
        actor_role: 'HQ_STAFF',
        action_type: 'ACCESS',
      });
    } finally {
      await hq.end();
    }
  });

  it('the Super Admin and Admin system roles already hold audit.read (no new permission, no roles:upgrade)', async () => {
    for (const roleId of [superAdminRole, adminRole]) {
      const granted = await owner.rolePermission.count({
        where: { tenantId: tenant, roleId, permission: { code: 'audit.read' } },
      });
      expect(granted).toBe(1);
    }
    const others = await owner.role.findMany({
      where: { tenantId: tenant, id: { notIn: [superAdminRole, adminRole] } },
      select: { permissions: { where: { permission: { code: 'audit.read' } } } },
    });
    expect(others.every((r) => r.permissions.length === 0)).toBe(true);
  });
});
