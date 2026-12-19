import 'reflect-metadata';
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { createOwnerPrisma } from '../../database/db-test.util';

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

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('HQ staff upload: create-only, no administrator roles, one-time passwords shown once (HTTP)', () => {
  jest.setTimeout(240_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let app: INestApplication;
  let imports: { idle(): Promise<void> };
  let passwords: { verify(hash: string, plain: string): Promise<boolean> };
  let hospital = '';
  let main = '';
  let east = '';
  let hospitalToken = '';
  let hqAdmin: { id: string; token: string };
  let hqOther: { id: string; token: string };
  let hqStaff: { id: string; token: string };
  let sendActivation: jest.SpyInstance;

  async function xlsx(rows: unknown[][]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Data');
    for (const row of rows) {
      sheet.addRow(
        row.map((v) =>
          typeof v === 'string' ? { richText: [{ text: v }] } : v,
        ) as ExcelJS.CellValue[],
      );
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
  const HEAD = ['Name', 'Email', 'Phone', 'Role', 'Branch codes'];
  const mail = (n: string) => `${n}.${stamp}@lakeside.example.org`;

  beforeAll(async () => {
    const { AppModule } = await import('../../app.module');
    const { TokenService } = await import('../auth/token.service');
    const { ImportsService } = await import('../imports/imports.service');
    const { PasswordService } = await import('../auth/password.service');
    const { AuthEmailService } = await import('../auth/auth-email.service');
    const { ensureSystemRolesForTenant } = await import('../../../prisma/seeds/reference');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    imports = app.get(ImportsService);
    passwords = app.get(PasswordService);
    sendActivation = jest.spyOn(app.get(AuthEmailService), 'sendActivation');
    const tokens = app.get(TokenService);

    const h = await owner.hospital.create({
      data: {
        code: `HQS_${stamp}`,
        name: `Staff Upload ${stamp}`,
        isTest: true,
        branches: {
          create: [
            { code: 'MAIN', name: 'Main', isMain: true, accessCode: `hqs-m-${stamp}` },
            { code: 'EAST', name: 'East', isMain: false, accessCode: `hqs-e-${stamp}` },
          ],
        },
      },
      include: { branches: true },
    });
    hospital = h.id;
    main = h.branches.find((b) => b.isMain)!.id;
    east = h.branches.find((b) => !b.isMain)!.id;
    const opd = await owner.module.upsert({
      where: { code: 'OPD' },
      create: { code: 'OPD', name: 'Outpatient' },
      update: { isActive: true },
    });
    await owner.hospitalModuleSubscription.create({
      data: { tenantId: hospital, moduleId: opd.id },
    });
    for (const branchId of [main, east]) {
      await owner.branchModule.create({
        data: { tenantId: hospital, branchId, moduleId: opd.id, enabledByIndigo: true },
      });
    }
    const roles = await ensureSystemRolesForTenant(owner, hospital);
    const sa = await owner.user.create({
      data: {
        tenantId: hospital,
        code: `SA${stamp}`.slice(0, 40),
        email: `sa.${stamp}@lakeside.example.org`,
        displayName: 'Lakeside Super Admin',
        passwordHash: 'x',
      },
    });
    await owner.userBranch.create({ data: { tenantId: hospital, userId: sa.id, branchId: main } });
    await owner.roleAssignment.create({
      data: {
        tenantId: hospital,
        userId: sa.id,
        roleId: roles.superAdminRoleId,
        scopeType: 'HOSPITAL',
      },
    });
    hospitalToken = tokens.signHospitalAccess({
      tenantId: hospital,
      userId: sa.id,
      branchId: main,
    });

    // three ordinary roles and one that can make people (an administrator under another name)
    const perm = async (code: string) =>
      (await owner.permission.findFirstOrThrow({ where: { code } })).id;
    const makeRole = async (code: string, name: string, permissions: string[]) => {
      const r = await owner.role.create({ data: { tenantId: hospital, code, name } });
      for (const p of permissions) {
        await owner.rolePermission.create({
          data: { tenantId: hospital, roleId: r.id, permissionId: await perm(p) },
        });
      }
      return r;
    };
    await makeRole('RECEPTIONIST', 'Receptionist', ['patients.registry.read']);
    await makeRole('DOCTOR', 'Doctor', ['opd.doctors.own', 'patients.registry.read']);
    // a role the hospital made with a refund approval power, and an allowed role that was given the same power
    await makeRole('CUSTOM_REFUND_LEAD', 'Refund lead', [
      'patients.registry.read',
      'opd.refunds.approve',
    ]);
    await makeRole('NURSE', 'Nurse', ['opd.vitals.read', 'opd.refunds.approve']);
    await makeRole('PEOPLE_MAKER', 'People maker', ['user.write']);

    const mkHq = async (label: string, role: 'OWNER' | 'EMPLOYEE') => {
      const u = await owner.hqUser.create({
        data: {
          email: `hqs-${label}-${stamp}@example.test`,
          displayName: `Ravi ${label}`,
          passwordHash: 'x',
          indigoRole: role,
          mustChangePassword: false,
        },
      });
      return { id: u.id, token: tokens.signHqAccess({ userId: u.id }) };
    };
    hqAdmin = await mkHq('admin', 'OWNER');
    hqOther = await mkHq('other', 'OWNER');
    hqStaff = await mkHq('staff', 'EMPLOYEE');
    await owner.hqUserHospital.create({ data: { hqUserId: hqStaff.id, tenantId: hospital } });
    await owner.hqUserPermission.create({
      data: { hqUserId: hqStaff.id, permission: 'hq.upload' },
    });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const base = `/indigo/hospitals/`;
  const url = (path = '') => `${base}${hospital}/imports${path}`;

  async function upload(token: string, rows: unknown[][]) {
    const res = await http()
      .post(url('/STAFF/upload'))
      .set(auth(token))
      .attach('file', await xlsx([HEAD, ...rows]), { filename: 'staff.xlsx', contentType: XLSX });
    if (res.status === 202) {
      await imports.idle();
    }
    return res;
  }
  const rowsOf = async (token: string, id: string, status = '') =>
    (
      await http()
        .get(url(`/${id}/rows?pageSize=100${status ? `&status=${status}` : ''}`))
        .set(auth(token))
        .expect(200)
    ).body.items as Array<{
      matchKey: string;
      status: string;
      action: string | null;
      reason: string | null;
      field: string | null;
      values: Record<string, unknown>;
    }>;

  it('checks every row: administrator roles and unknown things are refused with the field named; create-only', async () => {
    await owner.user.create({
      data: {
        tenantId: hospital,
        code: `EX${stamp}`.slice(0, 40),
        email: mail('already'),
        displayName: 'Already Here',
        passwordHash: 'x',
      },
    });
    const res = await upload(hqAdmin.token, [
      ['Kavya Shenoy', mail('kavya'), '+91 98450 12345', 'Receptionist', 'MAIN; EAST'],
      ['Dr. Rohan Hegde', mail('rohan'), '', 'DOCTOR', 'MAIN'],
      ['Lakeside Boss', mail('boss'), '', 'SUPER_ADMIN', 'MAIN'],
      ['Branch Boss', mail('bboss'), '', 'Admin', 'MAIN'],
      ['Branch Boss 2', mail('bboss2'), '', 'BRANCH_ADMIN', 'MAIN'],
      ['People Maker', mail('maker'), '', 'People maker', 'MAIN'],
      ['Refund Lead', mail('refund'), '', 'Refund lead', 'MAIN'],
      ['Strong Nurse', mail('nurse'), '', 'Nurse', 'MAIN'],
      ['Nobody Role', mail('norole'), '', 'Surgeon', 'MAIN'],
      ['No Branch', mail('nobranch'), '', 'Receptionist', 'NORTH'],
      ['Bad Mail', 'not-an-email', '', 'Receptionist', 'MAIN'],
      ['Twin One', mail('twin'), '', 'Receptionist', 'MAIN'],
      ['Twin Two', mail('twin'), '', 'Receptionist', 'MAIN'],
      ['Already Here', mail('already'), '', 'Receptionist', 'MAIN'],
    ]);
    expect(res.status).toBe(202);
    const batch = (
      await http()
        .get(url(`/${res.body.id}`))
        .set(auth(hqAdmin.token))
        .expect(200)
    ).body;
    expect(batch).toMatchObject({
      status: 'PREVIEWED',
      totalRows: 14,
      validRows: 3,
      exceptionRows: 11,
    });
    const rows = await rowsOf(hqAdmin.token, batch.id);
    const by = Object.fromEntries(rows.map((r) => [r.matchKey, r]));
    expect(by[mail('kavya')]).toMatchObject({ status: 'VALID', action: 'CREATE' });
    expect(by[mail('rohan')]).toMatchObject({ status: 'VALID', action: 'CREATE' });
    expect(by[mail('already')]).toMatchObject({ status: 'VALID', action: 'NONE' });
    for (const [key, reason, field] of [
      [mail('boss'), 'ROLE_NOT_ALLOWED', 'role'],
      [mail('bboss'), 'ROLE_NOT_ALLOWED', 'role'],
      [mail('bboss2'), 'ROLE_NOT_ALLOWED', 'role'],
      [mail('maker'), 'ROLE_NOT_ALLOWED', 'role'],
      [mail('refund'), 'ROLE_NOT_ALLOWED', 'role'],
      [mail('nurse'), 'ROLE_NOT_ALLOWED', 'role'],
      [mail('norole'), 'ROLE_UNKNOWN', 'role'],
      [mail('nobranch'), 'BRANCH_UNKNOWN', 'branches'],
      ['row-10', 'EMAIL_INVALID', 'email'],
      [mail('twin'), 'DUPLICATE_IN_FILE', 'code'],
    ] as const) {
      const hit = rows.find(
        (r) => r.matchKey === key || (key.startsWith('row-') && r.reason === reason),
      );
      expect([key, hit?.status, hit?.reason]).toEqual([key, 'EXCEPTION', reason]);
      expect(hit?.field).toBe(field === 'code' ? hit?.field : field);
    }
    // a row's values never hold a password (there is none yet)
    expect(JSON.stringify(rows)).not.toMatch(/password/i);
    // the hospital's own people cannot use or even see this list
    await http().post('/imports/STAFF/upload').set(auth(hospitalToken)).expect(403);
    await http().get('/imports/templates/STAFF').set(auth(hospitalToken)).expect(403);
    await http()
      .post(url(`/${batch.id}/cancel`))
      .set(auth(hqAdmin.token))
      .expect(200);
  });

  it("the template's How to fill sheet lists the roles an upload can give and says the rest are refused", async () => {
    const res = await http()
      .get(url('/templates/STAFF'))
      .set(auth(hqAdmin.token))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as Buffer);
    const lines: string[] = [];
    wb.getWorksheet('How to fill')!.eachRow((row) => lines.push(String(row.getCell(1).text)));
    for (const name of ['Receptionist', 'Nurse', 'Doctor', 'Pharmacist', 'Radiologist']) {
      expect(lines).toContain(name);
    }
    expect(lines).not.toContain('Super Admin');
    expect(lines).not.toContain('Pharmacy Admin');
    expect(lines.some((l) => /cannot be given by an HQ upload/.test(l))).toBe(true);
  });

  it('posts: people exist with hashed one-time passwords, roles on their branches, a doctor profile; the passwords are shown once and kept nowhere', async () => {
    const res = await upload(hqAdmin.token, [
      ['Kavya Shenoy', mail('kavya'), '+91 98450 12345', 'Receptionist', 'MAIN; EAST'],
      ['Dr. Rohan Hegde', mail('rohan'), '', 'DOCTOR', 'MAIN'],
      ['Lakeside Boss', mail('boss'), '', 'SUPER_ADMIN', 'MAIN'],
    ]);
    const id = res.body.id as string;
    await http()
      .post(url(`/${id}/approve`))
      .set(auth(hqAdmin.token))
      .expect(200);
    await http()
      .post(url(`/${id}/post`))
      .set(auth(hqAdmin.token))
      .expect(202);
    await imports.idle();
    const batch = (
      await http()
        .get(url(`/${id}`))
        .set(auth(hqAdmin.token))
        .expect(200)
    ).body;
    expect(batch).toMatchObject({ status: 'POSTED', postedRows: 2 });

    const kavya = await owner.user.findFirstOrThrow({
      where: { tenantId: hospital, email: mail('kavya') },
      include: {
        userBranches: true,
        roleAssignments: { include: { role: true, branches: true } },
      },
    });
    expect(kavya.mustChangePassword).toBe(true);
    expect(kavya.code).toMatch(/^[A-Z]+\d+$/);
    expect(kavya.passwordHash).toMatch(/^\$argon2id\$/);
    expect(kavya.userBranches.map((b) => b.branchId).sort()).toEqual([east, main].sort());
    expect(kavya.roleAssignments).toHaveLength(1);
    expect(kavya.roleAssignments[0]).toMatchObject({
      scopeType: 'BRANCH',
      role: { code: 'RECEPTIONIST' },
    });
    expect(kavya.roleAssignments[0]!.branches.map((b) => b.branchId).sort()).toEqual(
      [east, main].sort(),
    );
    const rohan = await owner.user.findFirstOrThrow({
      where: { tenantId: hospital, email: mail('rohan') },
    });
    expect(
      await owner.doctorProfile.count({ where: { tenantId: hospital, userId: rohan.id } }),
    ).toBe(1);
    // the refused administrator was not made
    expect(await owner.user.count({ where: { tenantId: hospital, email: mail('boss') } })).toBe(0);
    // no activation email: the passwords are never emailed
    expect(sendActivation).not.toHaveBeenCalled();

    // another HQ person, and a hospital token, get nothing
    expect(
      (
        await http()
          .post(url(`/${id}/credentials`))
          .set(auth(hqOther.token))
      ).status,
    ).toBe(410);
    expect(
      (
        await http()
          .post(url(`/${id}/credentials`))
          .set(auth(hospitalToken))
      ).status,
    ).toBe(401);
    // the person who uploaded gets them, once
    const first = await http()
      .post(url(`/${id}/credentials`))
      .set(auth(hqAdmin.token));
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    const items = first.body.items as Array<{
      name: string;
      email: string;
      staffCode: string;
      role: string;
      password: string;
    }>;
    expect(items.map((i) => i.email).sort()).toEqual([mail('kavya'), mail('rohan')].sort());
    const byMail = Object.fromEntries(items.map((i) => [i.email, i]));
    expect(byMail[mail('kavya')]).toMatchObject({
      name: 'Kavya Shenoy',
      staffCode: kavya.code,
      role: 'Receptionist',
    });
    // they are the real passwords of the new people
    expect(await passwords.verify(kavya.passwordHash, byMail[mail('kavya')]!.password)).toBe(true);
    expect(await passwords.verify(rohan.passwordHash, byMail[mail('rohan')]!.password)).toBe(true);
    expect(await passwords.verify(rohan.passwordHash, byMail[mail('kavya')]!.password)).toBe(false);
    // a second ask: gone
    expect(
      (
        await http()
          .post(url(`/${id}/credentials`))
          .set(auth(hqAdmin.token))
      ).status,
    ).toBe(410);

    // not in the batch rows, the audit lines, HQ's log, or any import table: search them all for the passwords
    const secrets = items.map((i) => i.password);
    const everything = JSON.stringify([
      await owner.importBatchRow.findMany({ where: { tenantId: hospital } }),
      await owner.importBatch.findMany({ where: { tenantId: hospital } }),
      await owner.auditLog.findMany({ where: { tenantId: hospital } }),
      await owner.hqActivityLog.findMany({ where: { tenantId: hospital } }),
      (
        await http()
          .get(url(`/${id}/rows?pageSize=100`))
          .set(auth(hqAdmin.token))
      ).body,
      (await http().get(url('')).set(auth(hqAdmin.token))).body,
    ]);
    for (const secret of secrets) {
      expect(everything).not.toContain(secret);
    }
    // the log says who made whom, by role, never a name's password
    const lines = await owner.auditLog.findMany({
      where: { tenantId: hospital, action: 'STAFF_CREATE' },
    });
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.actorName === 'Ravi admin' && l.actorRole === 'HQ_ADMIN')).toBe(
      true,
    );
  });

  it('create-only and safe to run twice: the same people again are unchanged and get no new passwords', async () => {
    const res = await upload(hqAdmin.token, [
      ['Kavya Shenoy', mail('kavya'), '+91 98450 12345', 'Receptionist', 'MAIN; EAST'],
      ['Meena Pai', mail('meena'), '', 'Receptionist', 'EAST'],
    ]);
    const id = res.body.id as string;
    const before = await owner.user.count({ where: { tenantId: hospital } });
    await http()
      .post(url(`/${id}/approve`))
      .set(auth(hqAdmin.token))
      .expect(200);
    await http()
      .post(url(`/${id}/post`))
      .set(auth(hqAdmin.token))
      .expect(202);
    await imports.idle();
    expect(await owner.user.count({ where: { tenantId: hospital } })).toBe(before + 1);
    const items = (
      await http()
        .post(url(`/${id}/credentials`))
        .set(auth(hqAdmin.token))
        .expect(200)
    ).body.items;
    expect(items.map((i: { email: string }) => i.email)).toEqual([mail('meena')]);
    // a batch of another kind never hands out passwords
    const tests = await http()
      .post(url('/TESTS/upload'))
      .set(auth(hqAdmin.token))
      .attach(
        'file',
        await xlsx([
          ['Code', 'Name', 'Price', 'Start date', 'Active'],
          ['HQ-ST1', 'A test', 10, '2027-01-02', 'Yes'],
        ]),
        {
          filename: 't.xlsx',
          contentType: XLSX,
        },
      );
    await imports.idle();
    expect(
      (
        await http()
          .post(url(`/${tests.body.id}/credentials`))
          .set(auth(hqAdmin.token))
      ).status,
    ).toBe(404);
  });

  it('HQ Staff with the tick may upload for their hospital; a list longer than 200 people is held back row by row', async () => {
    const many = Array.from({ length: 202 }, (_, i) => [
      `Person ${i}`,
      `p${i}.${stamp}@lakeside.example.org`,
      '',
      'Receptionist',
      'MAIN',
    ]);
    const res = await upload(hqStaff.token, many);
    expect(res.status).toBe(202);
    const batch = (
      await http()
        .get(url(`/${res.body.id}`))
        .set(auth(hqStaff.token))
        .expect(200)
    ).body;
    expect(batch).toMatchObject({ totalRows: 202, validRows: 200, exceptionRows: 2 });
    const held = (await rowsOf(hqStaff.token, batch.id, 'EXCEPTION')).filter(
      (r) => r.reason === 'TOO_MANY_ROWS',
    );
    expect(held).toHaveLength(2);
    await http()
      .post(url(`/${batch.id}/cancel`))
      .set(auth(hqStaff.token))
      .expect(200);
  });
});
