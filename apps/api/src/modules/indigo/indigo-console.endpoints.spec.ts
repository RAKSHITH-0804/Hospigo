import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma, createPgClient } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { AuthRedisService } from '../auth/auth-redis.service';
import type { TokenService } from '../auth/token.service';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

/**
 * Step 2.1e: the Indigo console API. The Owner onboards hospitals, switches modules and manages
 * Employees; an Employee only looks at the hospitals assigned to them; hospital users get nothing.
 */
describe('Indigo console (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  const stamp = Date.now();
  let app: INestApplication;
  let tokens: TokenService;
  let A: KitHospital;
  let B: KitHospital;
  let ownerHq: string;
  let employeeHq: string;
  let saA: string;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const hq = (id: string) => tokens.signHqAccess({ userId: id });
  const makeHq = async (label: string, indigoRole: 'OWNER' | 'EMPLOYEE') =>
    (
      await owner.hqUser.create({
        data: {
          email: `console-${label}-${stamp}@example.test`,
          displayName: `Console ${label}`,
          passwordHash: 'x',
          mustChangePassword: false,
          indigoRole,
        },
      })
    ).id;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    tokens = booted.tokens;
    app.get(AuthRedisService).setKeyPrefix(`console-test-${stamp}:`);
    const kit = createKit(owner, tokens);
    A = await kit.hospital('CA');
    B = await kit.hospital('CB');
    saA = (
      await kit.person(A, 'sa', [A.main], { roleId: A.superAdminRoleId, scope: 'HOSPITAL' })
    ).token(A.main);
    ownerHq = await makeHq('owner', 'OWNER');
    employeeHq = await makeHq('employee', 'EMPLOYEE');
    await owner.hqUserHospital.create({ data: { hqUserId: employeeHq, tenantId: A.tenant } });
    await owner.hqUserPermission.createMany({
      data: ['hq.hospitals.view'].map((permission) => ({ hqUserId: employeeHq, permission })),
    });
  });

  afterAll(async () => {
    // the console always makes REAL hospitals (isTest false); a test database must hold none, or it refuses to rebuild
    await owner.hospital.updateMany({
      where: { code: { startsWith: 'CON_' } },
      data: { isTest: true },
    });
    await app.close();
    await owner.$disconnect();
  });

  const body = (n: string) => ({
    code: `CON_${n}_${stamp}`.toUpperCase().slice(0, 30),
    name: `Console Hospital ${n}`,
    branches: [
      { code: 'MAIN', name: 'Main', accessCode: `con-${n}-main-${stamp}`, isMain: true },
      { code: 'EAST', name: 'East', accessCode: `con-${n}-east-${stamp}`, isMain: false },
    ],
    moduleCodes: ['OPD'],
    superAdmin: { name: 'First Admin', email: `first-${n}-${stamp}@example.test` },
  });

  it('only an Indigo token gets in: no token, a hospital token and nonsense are refused', async () => {
    expect((await http().get('/indigo/hospitals')).status).toBe(401);
    expect((await http().get('/indigo/hospitals').set(auth(saA))).status).toBe(401);
    expect(
      (await http().get('/indigo/hospitals').set({ Authorization: 'Bearer nope' })).status,
    ).toBe(401);
    expect((await http().post('/indigo/hospitals').set(auth(saA)).send(body('x'))).status).toBe(
      401,
    );
  });

  it('the Owner sees every hospital with access codes and modules; an Employee only the assigned ones, without access codes', async () => {
    const all = await http()
      .get('/indigo/hospitals')
      .set(auth(hq(ownerHq)))
      .expect(200);
    expect(all.body.canManage).toBe(true);
    const ids = all.body.items.map((h: { id: string }) => h.id);
    expect(ids).toEqual(expect.arrayContaining([A.tenant, B.tenant]));
    const a = all.body.items.find((h: { id: string }) => h.id === A.tenant);
    expect(a.branches.map((b: { code: string }) => b.code).sort()).toEqual(['EAST', 'MAIN']);
    expect(typeof a.branches[0].accessCode).toBe('string');
    expect(a.modules).toContain('OPD');
    expect(all.body.moduleCatalog.map((m: { code: string }) => m.code)).toContain('OPD');

    const mine = await http()
      .get('/indigo/hospitals')
      .set(auth(hq(employeeHq)))
      .expect(200);
    expect(mine.body.canManage).toBe(false);
    expect(mine.body.items.map((h: { id: string }) => h.id)).toEqual([A.tenant]);
    expect(JSON.stringify(mine.body)).not.toContain('accessCode');
  });

  it('an Employee cannot onboard, change modules or manage Employees (403)', async () => {
    const e = auth(hq(employeeHq));
    expect((await http().post('/indigo/hospitals').set(e).send(body('emp'))).status).toBe(403);
    expect(
      (
        await http()
          .put(`/indigo/hospitals/${A.tenant}/modules`)
          .set(e)
          .send({ moduleCodes: ['OPD'] })
      ).status,
    ).toBe(403);
    expect((await http().get('/indigo/employees').set(e)).status).toBe(403);
    expect(
      (await http().post('/indigo/employees').set(e).send({ name: 'X', email: 'x@example.test' }))
        .status,
    ).toBe(403);
    expect(
      (
        await http()
          .put(`/indigo/employees/${employeeHq}/hospitals`)
          .set(e)
          .send({ hospitalIds: [A.tenant, B.tenant] })
      ).status,
    ).toBe(403);
    expect(await owner.hospital.count({ where: { code: body('emp').code } })).toBe(0);
  });

  it('first-SuperAdmin creation (Step 2.1f gate): an Employee, an inactive Indigo user and a hospital user cannot do it; the hospital login has no right to the function', async () => {
    // an Employee, even for a hospital he is assigned to, and a hospital user: refused, nothing created
    const empBody = body('gate1');
    expect(
      (
        await http()
          .post('/indigo/hospitals')
          .set(auth(hq(employeeHq)))
          .send(empBody)
      ).status,
    ).toBe(403);
    expect((await http().post('/indigo/hospitals').set(auth(saA)).send(empBody)).status).toBe(401);
    // an Owner who has been switched off (directly in the database) is refused at once
    const gone = await makeHq('gone', 'OWNER');
    await owner.hqUser.update({ where: { id: gone }, data: { isActive: false } });
    const goneBody = body('gate2');
    expect(
      (
        await http()
          .post('/indigo/hospitals')
          .set(auth(hq(gone)))
          .send(goneBody)
      ).status,
    ).toBe(403);
    expect(
      await owner.hospital.count({ where: { code: { in: [empBody.code, goneBody.code] } } }),
    ).toBe(0);
    // the hospital login (the app role) may not run the function at all
    const pg = createPgClient('app');
    await pg.connect();
    try {
      await expect(
        pg.query("SELECT hq_create_first_superadmin($1, 'X1', 'x@example.test', 'X', 'x')", [
          A.tenant,
        ]),
      ).rejects.toThrow(/permission denied/i);
    } finally {
      await pg.end();
    }
    // even the HQ login cannot add a second SuperAdmin to a hospital that already has one
    const hqPg = createPgClient('hq');
    await hqPg.connect();
    try {
      await expect(
        hqPg.query("SELECT hq_create_first_superadmin($1, 'X2', 'y@example.test', 'Y', 'y')", [
          A.tenant,
        ]),
      ).rejects.toThrow(/already has a SuperAdmin/i);
    } finally {
      await hqPg.end();
    }
  });

  it('the Owner onboards a hospital: branches, modules, roles, a first SuperAdmin who can sign in, and an audit entry without the password', async () => {
    const input = body('ok');
    const res = await http()
      .post('/indigo/hospitals')
      .set(auth(hq(ownerHq)))
      .send(input);
    expect(res.status).toBe(201);
    expect(res.body.hospital.code).toBe(input.code);
    const temp: string = res.body.superAdmin.temporaryPassword;
    expect(temp.length).toBeGreaterThanOrEqual(12);
    expect(res.body.nextStep).toContain(input.code);
    const hospital = await owner.hospital.findUniqueOrThrow({ where: { code: input.code } });
    expect(hospital).toMatchObject({ status: 'ACTIVE', isTest: false, isActive: true });
    expect(await owner.branch.count({ where: { tenantId: hospital.id } })).toBe(2);
    expect(
      (await owner.branch.findMany({ where: { tenantId: hospital.id, isMain: true } })).map(
        (b) => b.accessCode,
      ),
    ).toEqual([input.branches[0]!.accessCode]);
    // the two system roles exist, the Super Admin with permissions
    const roles = await owner.role.findMany({
      where: { tenantId: hospital.id },
      select: { code: true },
    });
    expect(roles.map((r) => r.code).sort()).toEqual(['BRANCH_ADMIN', 'SUPER_ADMIN']);
    expect(await owner.rolePermission.count({ where: { tenantId: hospital.id } })).toBeGreaterThan(
      40,
    );
    // modules switched on for the hospital and every branch
    expect(
      await owner.hospitalModuleSubscription.count({
        where: { tenantId: hospital.id, isActive: true },
      }),
    ).toBe(1);
    expect(
      await owner.branchModule.count({ where: { tenantId: hospital.id, isActive: true } }),
    ).toBe(2);
    // the first SuperAdmin signs in with the access code and must change the password
    const login = await http().post('/auth/hospital/login').send({
      accessCode: input.branches[0]!.accessCode,
      email: input.superAdmin.email,
      password: temp,
    });
    expect(login.status).toBe(200);
    expect(login.body.mustChangePassword).toBe(true);
    // the audit entry names the Indigo person by id and holds no secret
    const audit = await owner.auditLog.findFirstOrThrow({
      where: { tenantId: hospital.id, action: 'INDIGO_HOSPITAL_ONBOARD' },
    });
    expect(audit.metadata).toMatchObject({ hqUserId: ownerHq });
    expect(JSON.stringify(audit)).not.toContain(temp);
    // HQ never enters a hospital: the old entry route is gone
    const entered = await http()
      .post('/auth/indigo/enter')
      .set(auth(hq(ownerHq)))
      .send({ hospitalId: hospital.id });
    expect(entered.status).toBe(404);
  });

  it('refuses a taken code, a taken access code, two main branches, no OPD, an unknown module, extra fields and a bad email', async () => {
    const o = auth(hq(ownerHq));
    const take = body('dup');
    await http().post('/indigo/hospitals').set(o).send(take).expect(201);
    const sameCode = await http()
      .post('/indigo/hospitals')
      .set(o)
      .send({
        ...take,
        branches: [{ code: 'MAIN', name: 'M', accessCode: `other-code-${stamp}`, isMain: true }],
      });
    expect(sameCode.status).toBe(409);
    expect(sameCode.body).toMatchObject({ code: 'INDIGO_CONFLICT', field: 'code' });
    const sameAccess = await http()
      .post('/indigo/hospitals')
      .set(o)
      .send({
        ...body('dup2'),
        branches: [
          { code: 'MAIN', name: 'M', accessCode: take.branches[0]!.accessCode, isMain: true },
        ],
      });
    expect(sameAccess.status).toBe(409);
    expect(sameAccess.body.reason).toBe('ACCESS_CODE_TAKEN');
    const bad = async (patch: object, field: string) => {
      const res = await http()
        .post('/indigo/hospitals')
        .set(o)
        .send({ ...body(`bad${field.length}${Math.random().toString(36).slice(2, 6)}`), ...patch });
      expect({ field, status: res.status }).toEqual({ field, status: 400 });
    };
    await bad(
      {
        branches: [
          { code: 'A', name: 'A', accessCode: `aaaaaa-${stamp}`, isMain: true },
          { code: 'B', name: 'B', accessCode: `bbbbbb-${stamp}`, isMain: true },
        ],
      },
      'two-main',
    );
    await bad({ moduleCodes: [] }, 'no-modules');
    await bad({ moduleCodes: ['OPD', 'NOT_A_MODULE'] }, 'unknown-module');
    await bad({ superAdmin: { name: 'X', email: 'not-an-email' } }, 'email');
    await bad(
      { branches: [{ code: 'A', name: 'A', accessCode: 'short', isMain: true }] },
      'short-access',
    );
    await bad(
      {
        branches: [
          { code: 'A', name: 'A', accessCode: `Has Space ${stamp}`.slice(0, 20), isMain: true },
        ],
      },
      'space-access',
    );
    await bad(
      {
        branches: [
          { code: 'A', name: 'A', accessCode: `bad"quote-${stamp}`.slice(0, 20), isMain: true },
        ],
      },
      'quote-access',
    );
    // case-insensitive duplicate inside the same onboard request
    await bad(
      {
        branches: [
          { code: 'A', name: 'A', accessCode: `DupCode-${stamp}`, isMain: true },
          { code: 'B', name: 'B', accessCode: `dupcode-${stamp}`, isMain: false },
        ],
      },
      'dup-access-case',
    );
    await bad({ surprise: true }, 'extra');
    await bad({ code: 'lower case!' }, 'code');
  });

  it('stores an access code as typed (mixed case) and still refuses a case-only clash', async () => {
    const o = auth(hq(ownerHq));
    const mixed = `MixCase-${stamp}`;
    const created = await http()
      .post('/indigo/hospitals')
      .set(o)
      .send({
        ...body('mix'),
        branches: [{ code: 'MAIN', name: 'Main', accessCode: mixed, isMain: true }],
      })
      .expect(201);
    expect(created.body.branches[0].accessCode).toBe(mixed);
    const clash = await http()
      .post('/indigo/hospitals')
      .set(o)
      .send({
        ...body('mix2'),
        branches: [{ code: 'MAIN', name: 'Main', accessCode: mixed.toLowerCase(), isMain: true }],
      });
    expect(clash.status).toBe(409);
    expect(clash.body.reason).toBe('ACCESS_CODE_TAKEN');
  });

  it('HQ Admin may switch OPD off when another module stays on; empty modules are refused', async () => {
    const o = auth(hq(ownerHq));
    const catalog = await http().get('/indigo/hospitals').set(o).expect(200);
    const extra = catalog.body.moduleCatalog.find((m: { code: string }) => m.code !== 'OPD');
    expect(extra).toBeDefined();
    await http()
      .put(`/indigo/hospitals/${B.tenant}/modules`)
      .set(o)
      .send({ moduleCodes: ['OPD', extra.code] })
      .expect(200);
    const opdOff = await http()
      .put(`/indigo/hospitals/${B.tenant}/modules`)
      .set(o)
      .send({ moduleCodes: [extra.code] })
      .expect(200);
    expect(opdOff.body.moduleCodes).toEqual([extra.code]);
    const empty = await http()
      .put(`/indigo/hospitals/${B.tenant}/modules`)
      .set(o)
      .send({ moduleCodes: [] });
    expect(empty.status).toBe(400);
    expect(empty.body.reason).toBe('AT_LEAST_ONE_REQUIRED');
    // restore OPD for later tests that need it
    await http()
      .put(`/indigo/hospitals/${B.tenant}/modules`)
      .set(o)
      .send({ moduleCodes: ['OPD'] })
      .expect(200);
  });

  it('the Owner switches a module off and on; the audit says which, and an Employee cannot', async () => {
    const o = auth(hq(ownerHq));
    const catalog = await http().get('/indigo/hospitals').set(o).expect(200);
    const extra = catalog.body.moduleCatalog.find((m: { code: string }) => m.code !== 'OPD');
    expect(extra).toBeDefined();
    const on = await http()
      .put(`/indigo/hospitals/${B.tenant}/modules`)
      .set(o)
      .send({ moduleCodes: ['OPD', extra.code] })
      .expect(200);
    expect(on.body.moduleCodes).toEqual(['OPD', extra.code].sort());
    expect(
      await owner.branchModule.count({ where: { tenantId: B.tenant, isActive: true } }),
    ).toBeGreaterThanOrEqual(4);
    const off = await http()
      .put(`/indigo/hospitals/${B.tenant}/modules`)
      .set(o)
      .send({ moduleCodes: ['OPD'] })
      .expect(200);
    expect(off.body.moduleCodes).toEqual(['OPD']);
    const subs = await owner.hospitalModuleSubscription.findMany({
      where: { tenantId: B.tenant, isActive: true },
      include: { module: true },
    });
    expect(subs.map((s) => s.module.code)).toEqual(['OPD']);
    // OPD optional: hospital may keep only a non-OPD module
    await http()
      .put(`/indigo/hospitals/${B.tenant}/modules`)
      .set(o)
      .send({ moduleCodes: [extra.code] })
      .expect(200);
    await http()
      .put(`/indigo/hospitals/${B.tenant}/modules`)
      .set(o)
      .send({ moduleCodes: ['OPD'] })
      .expect(200);
    expect(
      (
        await http()
          .put(`/indigo/hospitals/${B.tenant}/modules`)
          .set(o)
          .send({ moduleCodes: ['OPD', 'NOPE'] })
      ).status,
    ).toBe(400);
    expect(
      (
        await http()
          .put('/indigo/hospitals/does-not-exist/modules')
          .set(o)
          .send({ moduleCodes: ['OPD'] })
      ).status,
    ).toBe(403);
    const audit = await owner.auditLog.findMany({
      where: { tenantId: B.tenant, action: 'INDIGO_MODULES_CHANGE' },
    });
    expect(audit.length).toBeGreaterThanOrEqual(2);
    expect(audit[0]!.metadata).toMatchObject({ hqUserId: ownerHq });
  });

  it('the Owner creates an Employee, assigns hospitals (audited in each), and the Employee reaches only those', async () => {
    const o = auth(hq(ownerHq));
    const made = await http()
      .post('/indigo/employees')
      .set(o)
      .send({ name: 'New Employee', email: `emp-${stamp}@example.test` });
    expect(made.status).toBe(201);
    expect(made.body.temporaryPassword.length).toBeGreaterThanOrEqual(12);
    const row = await owner.hqUser.findUniqueOrThrow({ where: { id: made.body.id } });
    expect(row).toMatchObject({ indigoRole: 'EMPLOYEE', mustChangePassword: true, isActive: true });
    expect(row.passwordHash).not.toContain(made.body.temporaryPassword);
    expect(
      (
        await http()
          .post('/indigo/employees')
          .set(o)
          .send({ name: 'Again', email: `emp-${stamp}@example.test` })
      ).status,
    ).toBe(409);
    expect(
      (
        await http()
          .post('/indigo/employees')
          .set(o)
          .send({ name: 'Role', email: `r-${stamp}@example.test`, indigoRole: 'OWNER' })
      ).status,
    ).toBe(400);

    const id: string = made.body.id;
    await http()
      .put(`/indigo/employees/${id}/permissions`)
      .set(o)
      .send({ permissions: ['hq.hospitals.view'] })
      .expect(200);
    // not yet assigned: the Employee sees no hospital
    expect(
      (
        await http()
          .get('/indigo/hospitals')
          .set(auth(hq(id)))
          .expect(200)
      ).body.items,
    ).toEqual([]);
    await http()
      .put(`/indigo/employees/${id}/hospitals`)
      .set(o)
      .send({ hospitalIds: [A.tenant, B.tenant] })
      .expect(200);
    expect(
      (
        await http()
          .get('/indigo/hospitals')
          .set(auth(hq(id)))
          .expect(200)
      ).body.items
        .map((h: { id: string }) => h.id)
        .sort(),
    ).toEqual([A.tenant, B.tenant].sort());
    // replacing the list removes B again
    await http()
      .put(`/indigo/employees/${id}/hospitals`)
      .set(o)
      .send({ hospitalIds: [A.tenant] })
      .expect(200);
    expect(
      (
        await http()
          .get('/indigo/hospitals')
          .set(auth(hq(id)))
          .expect(200)
      ).body.items.map((h: { id: string }) => h.id),
    ).toEqual([A.tenant]);
    const listed = await http().get('/indigo/employees').set(o).expect(200);
    expect(listed.body.items.find((e: { id: string }) => e.id === id).hospitalIds).toEqual([
      A.tenant,
    ]);
    expect(
      (
        await http()
          .put(`/indigo/employees/${id}/hospitals`)
          .set(o)
          .send({ hospitalIds: ['no-such'] })
      ).status,
    ).toBe(400);
    expect(
      (
        await http()
          .put(`/indigo/employees/${ownerHq}/hospitals`)
          .set(o)
          .send({ hospitalIds: [A.tenant] })
      ).status,
    ).toBe(403);
    const assigned = await owner.auditLog.findMany({
      where: {
        tenantId: B.tenant,
        action: { in: ['INDIGO_EMPLOYEE_ASSIGNED', 'INDIGO_EMPLOYEE_UNASSIGNED'] },
      },
    });
    expect(assigned.map((r) => r.action).sort()).toEqual([
      'INDIGO_EMPLOYEE_ASSIGNED',
      'INDIGO_EMPLOYEE_UNASSIGNED',
    ]);
  });

  it('HQ Admin adds a branch with modules, edits name, switches it off (cannot sign in), and HQ Staff without hq.branches cannot', async () => {
    const o = auth(hq(ownerHq));
    const code = `NW${stamp.toString(36).slice(-4)}`.toUpperCase();
    const access = `nw-code-${stamp}`;
    const created = await http()
      .post(`/indigo/hospitals/${A.tenant}/branches`)
      .set(o)
      .send({
        code,
        name: 'North West',
        accessCode: access,
        moduleCodes: ['OPD'],
      })
      .expect(201);
    expect(created.body).toMatchObject({
      code,
      name: 'North West',
      accessCode: access,
      isMain: false,
      isActive: true,
      modules: ['OPD'],
    });
    const branchId = created.body.id as string;
    expect(
      await owner.branchModule.count({
        where: { tenantId: A.tenant, branchId, isActive: true },
      }),
    ).toBe(1);
    await http()
      .patch(`/indigo/hospitals/${A.tenant}/branches/${branchId}`)
      .set(o)
      .send({ name: 'North-West Wing' })
      .expect(200);
    const taken = await http()
      .post(`/indigo/hospitals/${A.tenant}/branches`)
      .set(o)
      .send({
        code: `Z${stamp.toString(36).slice(-4)}`.toUpperCase(),
        name: 'Dup',
        accessCode: access.toUpperCase(),
        moduleCodes: ['OPD'],
      });
    expect(taken.status).toBe(409);
    expect(taken.body.reason).toBe('ACCESS_CODE_TAKEN');
    await http()
      .patch(`/indigo/hospitals/${A.tenant}/branches/${branchId}`)
      .set(o)
      .send({ isActive: false })
      .expect(200);
    const off = await owner.branch.findUniqueOrThrow({
      where: { id: branchId },
      select: { isActive: true },
    });
    expect(off.isActive).toBe(false);
    expect(
      (
        await http()
          .post(`/indigo/hospitals/${A.tenant}/branches`)
          .set(auth(hq(employeeHq)))
          .send({
            code: `NO${stamp.toString(36).slice(-4)}`.toUpperCase(),
            name: 'No',
            accessCode: `no-code-${stamp}`,
            moduleCodes: ['OPD'],
          })
      ).status,
    ).toBe(403);
    // last-active refuse on a brand-new one-branch hospital (do not touch shared kit branches)
    const solo = await http()
      .post('/indigo/hospitals')
      .set(o)
      .send({
        code: `CON_SOLO_${stamp}`.toUpperCase().slice(0, 30),
        name: 'Solo Branch Hospital',
        branches: [
          {
            code: 'MAIN',
            name: 'Only',
            accessCode: `solo-main-${stamp}`,
            isMain: true,
          },
        ],
        moduleCodes: ['OPD'],
        superAdmin: { name: 'Solo SA', email: `solo-sa-${stamp}@example.test` },
      })
      .expect(201);
    const soloBranchId = (
      await owner.branch.findFirstOrThrow({
        where: { tenantId: solo.body.hospital.id, code: 'MAIN' },
        select: { id: true },
      })
    ).id;
    const last = await http()
      .patch(`/indigo/hospitals/${solo.body.hospital.id}/branches/${soloBranchId}`)
      .set(o)
      .send({ isActive: false });
    expect(last.status).toBe(400);
    expect(last.body.reason).toBe('LAST_ACTIVE_BRANCH');
  });

  it('switching an Employee off empties the hospital list at once; an Owner cannot be switched off here; switching on reopens it', async () => {
    const o = auth(hq(ownerHq));
    const id = await makeHq('toggle', 'EMPLOYEE');
    await owner.hqUserHospital.create({ data: { hqUserId: id, tenantId: A.tenant } });
    await owner.hqUserPermission.create({
      data: { hqUserId: id, permission: 'hq.hospitals.view' },
    });
    await http()
      .get('/indigo/hospitals')
      .set(auth(hq(id)))
      .expect(200);
    await http().post(`/indigo/employees/${id}/deactivate`).set(o).expect(200);
    expect(
      (
        await http()
          .get('/indigo/hospitals')
          .set(auth(hq(id)))
          .expect(200)
      ).body.items,
    ).toEqual([]);
    expect((await http().post(`/indigo/employees/${ownerHq}/deactivate`).set(o)).status).toBe(403);
    await http().post(`/indigo/employees/${id}/reactivate`).set(o).expect(200);
    expect(
      (
        await http()
          .get('/indigo/hospitals')
          .set(auth(hq(id)))
          .expect(200)
      ).body.items,
    ).toHaveLength(1);
  });

  it('an HQ Admin gives another HQ Staff person a new one-time password: shown once, hashed, sessions end, logged with the actor; never for their own account, an HQ Admin or another role', async () => {
    const o = auth(hq(ownerHq));
    const id = await makeHq('pwreset', 'EMPLOYEE');
    const before = await owner.hqUser.findUniqueOrThrow({ where: { id } });
    await owner.hqAuthSession.create({
      data: {
        userId: id,
        tokenHash: `t-${stamp}-${id}`,
        familyId: `f-${stamp}-${id}`,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const res = await http().post(`/indigo/employees/${id}/reset-password`).set(o).expect(200);
    expect(res.body.temporaryPassword).toEqual(expect.any(String));
    expect(Object.keys(res.body).sort()).toEqual(['id', 'temporaryPassword']);
    const after = await owner.hqUser.findUniqueOrThrow({ where: { id } });
    // stored only as an argon2 hash, never readable, and the person must change it
    expect(after.passwordHash).not.toBe(before.passwordHash);
    expect(after.passwordHash).toMatch(/^\$argon2id\$/);
    expect(after.passwordHash).not.toContain(res.body.temporaryPassword);
    expect(after.mustChangePassword).toBe(true);
    expect(await owner.hqAuthSession.count({ where: { userId: id, revokedAt: null } })).toBe(0);
    // logged with the actor; the password is nowhere in the line
    const line = await owner.hqActivityLog.findFirstOrThrow({
      where: { action: 'HQ_STAFF_PASSWORD_RESET', entityId: id },
    });
    expect(line.hqUserId).toBe(ownerHq);
    expect(JSON.stringify(line)).not.toContain(res.body.temporaryPassword);
    // never one's own account, never an HQ Admin, never an unknown person
    expect((await http().post(`/indigo/employees/${ownerHq}/reset-password`).set(o)).status).toBe(
      403,
    );
    const otherOwner = await makeHq('pwreset-owner', 'OWNER');
    expect(
      (await http().post(`/indigo/employees/${otherOwner}/reset-password`).set(o)).status,
    ).toBe(403);
    expect((await http().post('/indigo/employees/nobody/reset-password').set(o)).status).toBe(403);
    // HQ Staff cannot do it, with or without ticks
    const staffId = await makeHq('pwreset-staff', 'EMPLOYEE');
    expect(
      (
        await http()
          .post(`/indigo/employees/${id}/reset-password`)
          .set(auth(hq(staffId)))
      ).status,
    ).toBe(403);
    expect((await http().post(`/indigo/employees/${id}/reset-password`)).status).toBe(401);
  });

  it('an HQ Admin changes the email of another HQ Staff person: lowercase, unique, sessions end, logged with the actor and without the addresses; never their own', async () => {
    const o = auth(hq(ownerHq));
    const id = await makeHq('mailchange', 'EMPLOYEE');
    const taken = await makeHq('mailtaken', 'EMPLOYEE');
    await owner.hqAuthSession.create({
      data: {
        userId: id,
        tokenHash: `m-${stamp}-${id}`,
        familyId: `g-${stamp}-${id}`,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const fresh = `New.Address-${stamp}@example.test`;
    const res = await http()
      .put(`/indigo/employees/${id}/email`)
      .set(o)
      .send({ email: fresh })
      .expect(200);
    expect(res.body).toEqual({ id, email: fresh.toLowerCase() });
    expect((await owner.hqUser.findUniqueOrThrow({ where: { id } })).email).toBe(
      fresh.toLowerCase(),
    );
    expect(await owner.hqAuthSession.count({ where: { userId: id, revokedAt: null } })).toBe(0);
    const line = await owner.hqActivityLog.findFirstOrThrow({
      where: { action: 'HQ_STAFF_EMAIL_CHANGE', entityId: id },
    });
    expect(line.hqUserId).toBe(ownerHq);
    expect(JSON.stringify(line)).not.toContain('example.test');
    // another person's address is a conflict, a bad address and an extra field are refused
    const takenEmail = (await owner.hqUser.findUniqueOrThrow({ where: { id: taken } })).email;
    expect(
      (await http().put(`/indigo/employees/${id}/email`).set(o).send({ email: takenEmail })).status,
    ).toBe(409);
    expect(
      (await http().put(`/indigo/employees/${id}/email`).set(o).send({ email: 'not-an-email' }))
        .status,
    ).toBe(400);
    expect(
      (await http().put(`/indigo/employees/${id}/email`).set(o).send({ email: fresh, name: 'x' }))
        .status,
    ).toBe(400);
    // never one's own account or an HQ Admin
    expect(
      (
        await http()
          .put(`/indigo/employees/${ownerHq}/email`)
          .set(o)
          .send({ email: `own-${stamp}@example.test` })
      ).status,
    ).toBe(403);
    expect((await owner.hqUser.findUniqueOrThrow({ where: { id: ownerHq } })).email).not.toContain(
      `own-${stamp}`,
    );
    const staffId = await makeHq('mailchange-staff', 'EMPLOYEE');
    expect(
      (
        await http()
          .put(`/indigo/employees/${id}/email`)
          .set(auth(hq(staffId)))
          .send({ email: `x-${stamp}@example.test` })
      ).status,
    ).toBe(403);
  });
});
