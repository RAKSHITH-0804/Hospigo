import 'reflect-metadata';
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createOwnerPrisma, createPgClient } from '../../database/db-test.util';

loadEnv({ path: path.resolve(process.cwd(), '../../.env') });
loadEnv({ path: path.resolve(process.cwd(), '.env') });

function testUrl(envKey: string, owner = false): string {
  const raw = process.env[envKey];
  if (!raw) {
    throw new Error(`${envKey} is required for the activity tests`);
  }
  const u = new URL(raw);
  if (owner && u.pathname.replace(/^\//, '') !== 'hospigo_test') {
    throw new Error('Refusing a non-test owner database');
  }
  if (!owner) {
    u.pathname = '/hospigo_test';
  }
  return u.toString();
}

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.DATABASE_URL_TEST || process.env.DATABASE_URL || '',
  DATABASE_URL_OWNER: testUrl(
    process.env.DATABASE_URL_OWNER_TEST ? 'DATABASE_URL_OWNER_TEST' : 'DATABASE_URL_OWNER',
    true,
  ),
  DATABASE_URL_HQ: testUrl('DATABASE_URL_HQ'),
  DATABASE_URL_PATIENT: testUrl('DATABASE_URL_PATIENT'),
  REDIS_URL: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  JWT_HOSPITAL_ACCESS_SECRET:
    process.env.JWT_HOSPITAL_ACCESS_SECRET || 'test-hospital-access-secret-min-32-chars!!',
  JWT_HQ_ACCESS_SECRET:
    process.env.JWT_HQ_ACCESS_SECRET || 'test-hq-access-secret-min-32-characters!!',
  JWT_PATIENT_ACCESS_SECRET:
    process.env.JWT_PATIENT_ACCESS_SECRET || 'test-patient-access-secret-min-32-chars!!',
  OTP_HASH_SECRET: process.env.OTP_HASH_SECRET || 'test-otp-hash-secret-min-32-characters!!',
});

describe('the hospital activity log (HTTP)', () => {
  jest.setTimeout(180_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let app: INestApplication;
  const tenants: Record<string, string> = {};
  let west = '';
  let east = '';
  let other = '';
  let superAdmin: { id: string; token: string };
  let eastAdmin: { id: string; token: string };
  let nobody: { id: string; token: string };
  let otherAdmin: { id: string; token: string };

  async function insertLine(
    tenant: string,
    data: {
      id: string;
      branch?: string | null;
      user?: string | null;
      name?: string;
      role?: string;
      module?: string;
      action: string;
      type?: string;
      result?: string;
      label?: string | null;
      at: string;
    },
  ) {
    const c = createPgClient('app');
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
      await c.query(
        `INSERT INTO audit_logs (id, tenant_id, actor_user_id, branch_id, action, entity_type, entity_label,
                                 actor_name, actor_role, module, action_type, result, source, created_at)
         VALUES ($1, $2, $3, $4, $5, 'X', $6, $7, $8, $9, $10, $11, 'AUTO', $12)`,
        [
          data.id,
          tenant,
          data.user ?? null,
          data.branch ?? null,
          data.action,
          data.label ?? null,
          data.name ?? null,
          data.role ?? null,
          data.module ?? null,
          data.type ?? null,
          data.result ?? 'SUCCESS',
          data.at,
        ],
      );
      await c.query('COMMIT');
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      await c.end();
    }
  }

  beforeAll(async () => {
    const { AppModule } = await import('../../app.module');
    const { TokenService } = await import('../auth/token.service');
    const { ensureSystemRolesForTenant } = await import('../../../prisma/seeds/reference');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    const tokens = app.get(TokenService);

    const makeHospital = async (label: string, twoBranches: boolean) => {
      const hospital = await owner.hospital.create({
        data: {
          code: `ACTL_${label}_${stamp}`,
          name: `Activity ${label}`,
          isTest: true,
          branches: {
            create: [
              {
                code: 'MAIN',
                name: `Main ${label}`,
                isMain: true,
                accessCode: `actl-${label}-m-${stamp}`,
              },
              ...(twoBranches
                ? [
                    {
                      code: 'EAST',
                      name: `East ${label}`,
                      isMain: false,
                      accessCode: `actl-${label}-e-${stamp}`,
                    },
                  ]
                : []),
            ],
          },
        },
        include: { branches: true },
      });
      tenants[label] = hospital.id;
      const roles = await ensureSystemRolesForTenant(owner, hospital.id);
      return { hospital, roles };
    };
    const person = async (
      tenant: string,
      key: string,
      branches: string[],
      role?: { id: string; scope: 'HOSPITAL' | 'BRANCH' },
    ) => {
      const u = await owner.user.create({
        data: {
          tenantId: tenant,
          code: `${key}${stamp}`.slice(0, 40),
          email: `actl_${key}_${stamp}@example.test`,
          displayName: `Name ${key}`,
          passwordHash: 'x',
        },
      });
      for (const branchId of branches) {
        await owner.userBranch.create({ data: { tenantId: tenant, userId: u.id, branchId } });
      }
      if (role) {
        const a = await owner.roleAssignment.create({
          data: { tenantId: tenant, userId: u.id, roleId: role.id, scopeType: role.scope },
        });
        if (role.scope === 'BRANCH') {
          for (const branchId of branches) {
            await owner.roleAssignmentBranch.create({
              data: { tenantId: tenant, assignmentId: a.id, branchId },
            });
          }
        }
      }
      return {
        id: u.id,
        token: tokens.signHospitalAccess({
          tenantId: tenant,
          userId: u.id,
          branchId: branches[0]!,
        }),
      };
    };

    const a = await makeHospital('A', true);
    const tA = a.hospital.id;
    west = a.hospital.branches.find((b) => b.isMain)!.id;
    east = a.hospital.branches.find((b) => !b.isMain)!.id;
    superAdmin = await person(tA, 'sa', [west, east], {
      id: a.roles.superAdminRoleId,
      scope: 'HOSPITAL',
    });
    eastAdmin = await person(tA, 'ea', [east], { id: a.roles.branchAdminRoleId, scope: 'BRANCH' });
    nobody = await person(tA, 'no', [west]);
    const b = await makeHospital('B', false);
    other = b.hospital.branches[0]!.id;
    otherAdmin = await person(b.hospital.id, 'oa', [other], {
      id: b.roles.superAdminRoleId,
      scope: 'HOSPITAL',
    });

    const day = (d: number, h = 10) =>
      `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00Z`;
    const lines = [
      {
        id: 'l01',
        branch: west,
        user: superAdmin.id,
        name: 'Meera Nair',
        role: 'SUPER_ADMIN',
        module: 'OPD',
        action: 'VISIT_CREATE',
        type: 'CREATE',
        label: '2627/00418',
        at: day(10),
      },
      {
        id: 'l02',
        branch: east,
        user: eastAdmin.id,
        name: 'Kiran Shah',
        role: 'BRANCH_ADMIN',
        module: 'PHARMACY',
        action: 'PHARMACY_BILL_PRINT',
        type: 'PRINT',
        label: 'S-2627-0007',
        at: day(11),
      },
      {
        id: 'l03',
        branch: east,
        user: eastAdmin.id,
        name: 'Kiran Shah',
        role: 'BRANCH_ADMIN',
        module: 'ADMIN',
        action: 'ACCESS_REFUSED',
        type: 'SECURITY',
        result: 'FAILURE',
        at: day(12),
      },
      {
        id: 'l04',
        branch: null,
        user: superAdmin.id,
        name: 'Meera Nair',
        role: 'SUPER_ADMIN',
        module: 'SETTINGS',
        action: 'SETTINGS_SAVE',
        type: 'UPDATE',
        at: day(13),
      },
      {
        id: 'l05',
        branch: west,
        user: superAdmin.id,
        name: 'Meera Nair',
        role: 'SUPER_ADMIN',
        module: 'AUTH',
        action: 'AUTH_LOGIN_SUCCESS',
        type: 'LOGIN',
        at: day(14),
      },
      {
        id: 'l06',
        branch: east,
        user: eastAdmin.id,
        name: 'Kiran Shah',
        role: 'BRANCH_ADMIN',
        module: 'AUTH',
        action: 'AUTH_LOGIN_SUCCESS',
        type: 'LOGIN',
        at: day(14, 11),
      },
    ];
    for (const l of lines) {
      await insertLine(tA, l);
    }
    await insertLine(b.hospital.id, {
      id: 'o01',
      branch: other,
      name: 'Other Person',
      action: 'SECRET_OTHER_HOSPITAL',
      at: day(15),
    });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const get = (token: string, query = '') =>
    request(app.getHttpServer())
      .get(`/activity${query}`)
      .set({ Authorization: `Bearer ${token}` });
  const mine = (res: request.Response) =>
    (res.body.items as Array<{ id: string }>)
      .map((i) => i.id)
      .filter((id) => /^[lo]\d\d$/.test(id));

  it('the Super Admin sees the whole hospital, newest first, and never another hospital', async () => {
    const res = await get(superAdmin.token);
    expect(res.status).toBe(200);
    expect(res.body.scope).toBe('HOSPITAL');
    expect(mine(res)).toEqual(['l06', 'l05', 'l04', 'l03', 'l02', 'l01']);
    expect(JSON.stringify(res.body)).not.toContain('SECRET_OTHER_HOSPITAL');
    // the lines hold who, where, what and which record, and nothing else
    const first = res.body.items.find((i: { id: string }) => i.id === 'l02');
    expect(Object.keys(first).sort()).toEqual(
      [
        'action',
        'actionType',
        'actorName',
        'actorRole',
        'at',
        'branch',
        'entityLabel',
        'entityType',
        'id',
        'module',
        'result',
        'statusCode',
      ].sort(),
    );
    expect(first).toMatchObject({
      actorName: 'Kiran Shah',
      branch: 'East A',
      entityLabel: 'S-2627-0007',
      module: 'PHARMACY',
    });
  });

  it('an Admin sees only the lines of the branches in scope (no hospital-wide lines either)', async () => {
    const res = await get(eastAdmin.token);
    expect(res.status).toBe(200);
    expect(res.body.scope).toBe('BRANCHES');
    expect(mine(res)).toEqual(['l06', 'l03', 'l02']);
    // asking for the other branch narrows to nothing; it never widens
    const west2 = await get(eastAdmin.token, `?branch=${west}`);
    expect(mine(west2)).toEqual([]);
    const filters = await request(app.getHttpServer())
      .get('/activity/filters')
      .set({ Authorization: `Bearer ${eastAdmin.token}` });
    expect(filters.body.branches.map((b: { id: string }) => b.id)).toEqual([east]);
    const people = filters.body.users.map((u: { id: string }) => u.id);
    // the people who work in the east branch (the Super Admin works in both); not the one who works only in the west
    expect(people).toEqual(expect.arrayContaining([eastAdmin.id, superAdmin.id]));
    expect(people).not.toContain(nobody.id);
  });

  it('pages without gaps or repeats, with a cursor', async () => {
    const seen: string[] = [];
    let cursor = '';
    for (let i = 0; i < 6; i += 1) {
      const res = await get(superAdmin.token, `?size=2${cursor ? `&cursor=${cursor}` : ''}`);
      expect(res.status).toBe(200);
      seen.push(...mine(res));
      if (!res.body.nextCursor) {
        break;
      }
      cursor = res.body.nextCursor;
    }
    // the log lines of this very test (the view of the log itself) come first; ours are in order and complete
    expect(seen.filter((id) => id.startsWith('l'))).toEqual([
      'l06',
      'l05',
      'l04',
      'l03',
      'l02',
      'l01',
    ]);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('filters by user, role, module, type, result, day range and search text', async () => {
    const q = async (query: string) => mine(await get(superAdmin.token, query));
    expect(await q(`?user=${eastAdmin.id}`)).toEqual(['l06', 'l03', 'l02']);
    expect(await q('?role=SUPER_ADMIN')).toEqual(['l05', 'l04', 'l01']);
    expect(await q('?module=AUTH')).toEqual(['l06', 'l05']);
    expect(await q('?type=PRINT')).toEqual(['l02']);
    expect(await q('?result=FAILURE')).toEqual(['l03']);
    expect(await q('?from=2026-12-12&to=2026-12-13')).toEqual(['l04', 'l03']);
    expect(await q('?q=S-2627-0007')).toEqual(['l02']);
    expect(await q('?q=kiran')).toEqual(['l06', 'l03', 'l02']);
    expect(await q(`?branch=${east}&module=AUTH`)).toEqual(['l06']);
  });

  it('refuses a filter that is not one of the known shapes, naming the field', async () => {
    for (const [query, field] of [
      ['?module=NOPE', 'module'],
      ['?type=drop table', 'type'],
      ['?result=MAYBE', 'result'],
      ['?from=yesterday', 'from'],
      ['?from=2026-12-14&to=2026-12-01', 'to'],
      ['?cursor=zzz', 'cursor'],
      ['?size=1000', 'size'],
      ['?user=a%20b', 'user'],
      [`?q=${'x'.repeat(81)}`, 'q'],
    ] as const) {
      const res = await get(superAdmin.token, query);
      expect([query, res.status, res.body.field]).toEqual([query, 400, field]);
    }
  });

  it('a person without the permission is refused and the refusal is a line; a call without a token is 401', async () => {
    expect((await get(nobody.token)).status).toBe(403);
    expect((await get(nobody.token, '?x=1')).status).toBe(403);
    expect((await request(app.getHttpServer()).get('/activity')).status).toBe(401);
    const refused = await owner.auditLog.findFirst({
      where: { tenantId: tenants.A, actorUserId: nobody.id, action: 'ACCESS_REFUSED' },
    });
    expect(refused).toMatchObject({ result: 'FAILURE', statusCode: 403, module: 'ADMIN' });
  });

  it('another hospital sees only its own lines; opening the log is itself a line', async () => {
    const res = await get(otherAdmin.token);
    expect(mine(res)).toEqual(['o01']);
    const view = await owner.auditLog.findFirst({
      where: { tenantId: tenants.A, actorUserId: superAdmin.id, action: 'ACTIVITY_LOG_VIEW' },
    });
    expect(view).toMatchObject({ source: 'READ', entityType: 'ACTIVITY_LOG' });
  });
});
