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

describe('HQ data upload: Indigo uploads master data for a hospital through its own door (HTTP)', () => {
  jest.setTimeout(240_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let app: INestApplication;
  let imports: { idle(): Promise<void> };
  let hospitalA = '';
  let hospitalB = '';
  let ownerUserA = '';
  let noAdminHospital = '';
  let hqAdmin: { id: string; token: string };
  let hqStaff: { id: string; token: string };
  let hqStaffNoTick: { id: string; token: string };
  let hospitalToken = '';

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

  beforeAll(async () => {
    const { AppModule } = await import('../../app.module');
    const { TokenService } = await import('../auth/token.service');
    const { ImportsService } = await import('../imports/imports.service');
    const { ensureSystemRolesForTenant } = await import('../../../prisma/seeds/reference');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    imports = app.get(ImportsService);
    const tokens = app.get(TokenService);

    const make = async (label: string, withAdmin: boolean) => {
      const hospital = await owner.hospital.create({
        data: {
          code: `HQU_${label}_${stamp}`,
          name: `Upload ${label} ${stamp}`,
          isTest: true,
          branches: {
            create: [
              { code: 'MAIN', name: 'Main', isMain: true, accessCode: `hqu-${label}-${stamp}` },
            ],
          },
        },
        include: { branches: true },
      });
      const opd = await owner.module.upsert({
        where: { code: 'OPD' },
        create: { code: 'OPD', name: 'Outpatient' },
        update: { isActive: true },
      });
      await owner.hospitalModuleSubscription.create({
        data: { tenantId: hospital.id, moduleId: opd.id },
      });
      await owner.branchModule.create({
        data: {
          tenantId: hospital.id,
          branchId: hospital.branches[0]!.id,
          moduleId: opd.id,
          enabledByIndigo: true,
        },
      });
      const roles = await ensureSystemRolesForTenant(owner, hospital.id);
      let adminId = '';
      if (withAdmin) {
        const u = await owner.user.create({
          data: {
            tenantId: hospital.id,
            code: `SA${label}${stamp}`.slice(0, 40),
            email: `hqu_sa_${label}_${stamp}@example.test`,
            displayName: `Super Admin ${label}`,
            passwordHash: 'x',
          },
        });
        await owner.userBranch.create({
          data: { tenantId: hospital.id, userId: u.id, branchId: hospital.branches[0]!.id },
        });
        await owner.roleAssignment.create({
          data: {
            tenantId: hospital.id,
            userId: u.id,
            roleId: roles.superAdminRoleId,
            scopeType: 'HOSPITAL',
          },
        });
        adminId = u.id;
        hospitalToken =
          hospitalToken ||
          tokens.signHospitalAccess({
            tenantId: hospital.id,
            userId: u.id,
            branchId: hospital.branches[0]!.id,
          });
      }
      return { id: hospital.id, adminId };
    };
    const a = await make('A', true);
    const b = await make('B', true);
    const c = await make('C', false);
    hospitalA = a.id;
    ownerUserA = a.adminId;
    hospitalB = b.id;
    noAdminHospital = c.id;

    const mkHq = async (label: string, role: 'OWNER' | 'EMPLOYEE') => {
      const u = await owner.hqUser.create({
        data: {
          email: `hqu-${label}-${stamp}@example.test`,
          displayName: `Ravi ${label}`,
          passwordHash: 'x',
          indigoRole: role,
          mustChangePassword: false,
        },
      });
      return { id: u.id, token: tokens.signHqAccess({ userId: u.id }) };
    };
    hqAdmin = await mkHq('admin', 'OWNER');
    hqStaff = await mkHq('staff', 'EMPLOYEE');
    hqStaffNoTick = await mkHq('noticks', 'EMPLOYEE');
    // HQ Staff works on hospital A only, and holds hq.upload
    await owner.hqUserHospital.create({ data: { hqUserId: hqStaff.id, tenantId: hospitalA } });
    await owner.hqUserPermission.create({
      data: { hqUserId: hqStaff.id, permission: 'hq.upload' },
    });
    await owner.hqUserHospital.create({
      data: { hqUserId: hqStaffNoTick.id, tenantId: hospitalA },
    });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const base = (hospital: string) => `/indigo/hospitals/${hospital}/imports`;
  const testsFile = (rows: unknown[][]) =>
    xlsx([['Code', 'Name', 'Price', 'Start date', 'Active'], ...rows]);

  async function upload(token: string, hospital: string, type: string, file: Buffer) {
    const res = await http()
      .post(`${base(hospital)}/${type}/upload`)
      .set(auth(token))
      .attach('file', file, { filename: 'list.xlsx', contentType: XLSX });
    if (res.status === 202) {
      await imports.idle();
    }
    return res;
  }
  const batchOf = async (token: string, hospital: string, id: string) =>
    (
      await http()
        .get(`${base(hospital)}/${id}`)
        .set(auth(token))
        .expect(200)
    ).body;

  it('uploads, previews, approves and posts tests and prices for the hospital; safe to run twice, a re-upload updates by code', async () => {
    const file = await testsFile([
      ['HQ-CBC', 'Complete blood count', 350, '2026-12-01', 'Yes'],
      ['HQ-LFT', 'Liver function test', 900, '2026-12-01', 'Yes'],
    ]);
    const up = await upload(hqAdmin.token, hospitalA, 'TESTS', file);
    expect(up.status).toBe(202);
    const batch = await batchOf(hqAdmin.token, hospitalA, up.body.id);
    expect(batch).toMatchObject({
      status: 'PREVIEWED',
      totalRows: 2,
      validRows: 2,
      exceptionRows: 0,
    });
    expect(batch.createdByName).toBe('Ravi admin (HQ)');

    // the same file again while the first is active: refused, nothing doubles
    expect((await upload(hqAdmin.token, hospitalA, 'TESTS', file)).status).toBe(409);

    await http()
      .post(`${base(hospitalA)}/${batch.id}/approve`)
      .set(auth(hqAdmin.token))
      .expect(200);
    await http()
      .post(`${base(hospitalA)}/${batch.id}/post`)
      .set(auth(hqAdmin.token))
      .expect(202);
    await imports.idle();
    expect((await batchOf(hqAdmin.token, hospitalA, batch.id)).status).toBe('POSTED');
    const items = await owner.chargeItem.findMany({
      where: { tenantId: hospitalA, code: { startsWith: 'HQ-' } },
    });
    expect(items.map((i) => i.code).sort()).toEqual(['HQ-CBC', 'HQ-LFT']);

    // a changed price in a new file updates the same test by code (a new price version, never an edit)
    const second = await upload(
      hqAdmin.token,
      hospitalA,
      'TESTS',
      await testsFile([['HQ-CBC', 'Complete blood count', 400, '2027-01-02', 'Yes']]),
    );
    expect(second.status).toBe(202);
    const sb = await batchOf(hqAdmin.token, hospitalA, second.body.id);
    expect(sb.validRows).toBe(1);
    await http()
      .post(`${base(hospitalA)}/${sb.id}/approve`)
      .set(auth(hqAdmin.token))
      .expect(200);
    await http()
      .post(`${base(hospitalA)}/${sb.id}/post`)
      .set(auth(hqAdmin.token))
      .expect(202);
    await imports.idle();
    expect(await owner.chargeItem.count({ where: { tenantId: hospitalA, code: 'HQ-CBC' } })).toBe(
      1,
    );
    const prices = await owner.chargeItemPrice.findMany({
      where: { tenantId: hospitalA, chargeItem: { code: 'HQ-CBC' } },
      orderBy: { createdAt: 'asc' },
    });
    expect(prices.map((p) => p.amountPaise)).toEqual([35000, 40000]);
    // the price rows name the real HQ person as author, never a hospital user (not even the hospital's Super Admin)
    expect(
      prices.every(
        (p) =>
          p.createdBy === null &&
          p.createdByHqUserId === hqAdmin.id &&
          p.createdByHqName === 'Ravi admin',
      ),
    ).toBe(true);
    expect(prices.some((p) => p.createdBy === ownerUserA)).toBe(false);
  });

  it('a doctor fee uploaded by HQ names the HQ person as author; the price history shows "HQ: <name>"; a row needs exactly one kind of author', async () => {
    const doc = await owner.user.create({
      data: {
        tenantId: hospitalA,
        code: `DR${stamp}`.slice(0, 40),
        email: `hqu_dr_${stamp}@example.test`,
        displayName: 'Dr Meera Rao',
        passwordHash: 'x',
      },
    });
    const branch = (await owner.branch.findFirst({ where: { tenantId: hospitalA } }))!;
    await owner.userBranch.create({
      data: { tenantId: hospitalA, userId: doc.id, branchId: branch.id },
    });
    const profile = await owner.doctorProfile.create({
      data: { tenantId: hospitalA, userId: doc.id, code: `HQDR${stamp}`, availabilityOn: true },
    });
    const file = await xlsx([
      ['Doctor code', 'Visit type', 'Fee', 'Start date'],
      [profile.code, 'NEW', 600, '2027-02-01'],
    ]);
    const up = await upload(hqAdmin.token, hospitalA, 'DOCTOR_FEES', file);
    expect(up.status).toBe(202);
    const b = await batchOf(hqAdmin.token, hospitalA, up.body.id);
    expect(b.validRows).toBe(1);
    await http()
      .post(`${base(hospitalA)}/${b.id}/approve`)
      .set(auth(hqAdmin.token))
      .expect(200);
    await http()
      .post(`${base(hospitalA)}/${b.id}/post`)
      .set(auth(hqAdmin.token))
      .expect(202);
    await imports.idle();
    const after = await owner.importBatch.findUnique({ where: { id: b.id } });
    expect([after?.status, after?.errorMessage]).toEqual(['POSTED', null]);
    const fees = await owner.doctorFee.findMany({
      where: { tenantId: hospitalA, doctorProfileId: profile.id },
    });
    expect(fees).toHaveLength(1);
    expect(fees[0]).toMatchObject({
      createdBy: null,
      createdByHqUserId: hqAdmin.id,
      createdByHqName: 'Ravi admin',
    });
    // the hospital's price history names the HQ person, for fees and for test prices
    const feeHistory = await http()
      .get('/opd/prices/history')
      .query({ doctorProfileId: profile.id, visitType: 'NEW' })
      .set(auth(hospitalToken))
      .expect(200);
    expect(feeHistory.body.items.map((v: { createdByName: string }) => v.createdByName)).toEqual([
      'HQ: Ravi admin',
    ]);
    const item = await owner.chargeItem.findFirst({
      where: { tenantId: hospitalA, code: 'HQ-CBC' },
    });
    const itemHistory = await http()
      .get('/opd/prices/history')
      .query({ itemId: item!.id })
      .set(auth(hospitalToken))
      .expect(200);
    expect(
      itemHistory.body.items.every(
        (v: { createdByName: string }) => v.createdByName === 'HQ: Ravi admin',
      ),
    ).toBe(true);

    // the database refuses a row with no author, or with both kinds of author, on both tables
    const base_ = {
      tenantId: hospitalA,
      amountPaise: 1,
      effectiveFrom: new Date('2040-01-01'),
    };
    const feeRow = { ...base_, doctorProfileId: profile.id, visitType: 'NEW' as const };
    const itemRow = { ...base_, chargeItemId: item!.id };
    await expect(owner.doctorFee.create({ data: feeRow })).rejects.toThrow();
    await expect(
      owner.doctorFee.create({
        data: {
          ...feeRow,
          createdBy: ownerUserA,
          createdByHqUserId: hqAdmin.id,
          createdByHqName: 'Ravi admin',
        },
      }),
    ).rejects.toThrow();
    await expect(owner.chargeItemPrice.create({ data: itemRow })).rejects.toThrow();
    await expect(
      owner.chargeItemPrice.create({
        data: {
          ...itemRow,
          createdBy: ownerUserA,
          createdByHqUserId: hqAdmin.id,
          createdByHqName: 'Ravi admin',
        },
      }),
    ).rejects.toThrow();
    // an HQ author without its name snapshot is refused too
    await expect(
      owner.chargeItemPrice.create({ data: { ...itemRow, createdByHqUserId: hqAdmin.id } }),
    ).rejects.toThrow();
    // a hospital author still works (old rows and hospital screens are unchanged)
    await expect(
      owner.chargeItemPrice.create({ data: { ...itemRow, createdBy: ownerUserA } }),
    ).resolves.toBeTruthy();
  });

  it('every batch and line names the HQ person, never a hospital person; the hospital sees it too', async () => {
    const batches = await owner.importBatch.findMany({ where: { tenantId: hospitalA } });
    expect(batches.length).toBeGreaterThanOrEqual(2);
    for (const b of batches) {
      expect(b.createdBy).toBeNull();
      expect(b.createdByHqUserId).toBe(hqAdmin.id);
      expect(b.createdByHqName).toBe('Ravi admin');
    }
    const approved = batches.find((b) => b.status === 'POSTED')!;
    expect(approved.approvedBy).toBeNull();
    expect(approved.approvedByHqUserId).toBe(hqAdmin.id);

    // the hospital's own log
    const lines = await owner.auditLog.findMany({
      where: {
        tenantId: hospitalA,
        action: { in: ['IMPORT_BATCH_TRANSITION', 'IMPORT_BATCH_APPLY'] },
      },
    });
    expect(lines.length).toBeGreaterThanOrEqual(6);
    for (const l of lines) {
      expect(l).toMatchObject({
        actorUserId: null,
        actorName: 'Ravi admin',
        actorRole: 'HQ_ADMIN',
        module: 'HQ',
      });
      expect((l.metadata as { hqUserId?: string }).hqUserId).toBe(hqAdmin.id);
    }
    // HQ's own log: the requests, under the HQ person's name, for that hospital
    const hqLines = await owner.hqActivityLog.findMany({
      where: { hqUserId: hqAdmin.id, tenantId: hospitalA },
    });
    const actions = hqLines.map((l) => l.action);
    expect(actions.some((a) => a.includes('/imports/:type/upload'))).toBe(true);
    expect(actions.some((a) => a.includes('/imports/:id/approve'))).toBe(true);
    expect(actions.some((a) => a.includes('/imports/:id/post'))).toBe(true);
    expect(hqLines.every((l) => l.actorName === 'Ravi admin' && l.module === 'HQ')).toBe(true);
    // the hospital's Super Admin sees the batch, marked as HQ's
    const list = await http().get('/imports').set(auth(hospitalToken)).expect(200);
    expect(list.body.items.map((i: { createdByName: string }) => i.createdByName)).toContain(
      'Ravi admin (HQ)',
    );
  });

  it('HQ may upload master lists only (an allow-list); anything else is not a list at all', async () => {
    const { IMPORT_HQ_TYPES } = await import('../imports/import.config');
    expect([...IMPORT_HQ_TYPES].sort()).toEqual(
      ['DOCTOR_FEES', 'MEDICINES', 'RADIOLOGY_SCANS', 'STAFF', 'SUPPLIERS', 'TESTS'].sort(),
    );
    const file = await testsFile([['HQ-X', 'Whatever', 10, '2026-12-01', 'Yes']]);
    for (const type of ['PATIENTS', 'OPENING_STOCK', 'VISITS', 'BILLS', 'tests', 'TESTS ']) {
      const res = await upload(hqAdmin.token, hospitalA, type, file);
      expect([type, res.status]).toEqual([type, 404]);
    }
    const readiness = await http()
      .get(`${base(hospitalA)}/readiness`)
      .set(auth(hqAdmin.token))
      .expect(200);
    expect(readiness.body.types).toEqual([...IMPORT_HQ_TYPES]);
    expect(Object.keys(readiness.body.counts).sort()).toEqual(
      ['doctorFees', 'doctors', 'medicines', 'scans', 'staff', 'suppliers', 'tests'].sort(),
    );
    expect(readiness.body.counts.tests).toBeGreaterThanOrEqual(2);
  });

  it('permission and scope: HQ Staff needs the tick and the hospital; a hospital token and no token are refused; a hospital without a Super Admin is a conflict', async () => {
    const file = await testsFile([['HQ-S1', 'Scope test', 10, '2026-12-01', 'Yes']]);
    // HQ Staff with the tick works in their own hospital
    const own = await upload(hqStaff.token, hospitalA, 'TESTS', file);
    expect(own.status).toBe(202);
    // ...but not in another hospital, and nothing is written there
    const other = await upload(hqStaff.token, hospitalB, 'TESTS', file);
    expect(other.status).toBe(403);
    expect(await owner.importBatch.count({ where: { tenantId: hospitalB } })).toBe(0);
    for (const path of ['/readiness', '', '/templates/TESTS']) {
      expect(
        (
          await http()
            .get(`${base(hospitalB)}${path}`)
            .set(auth(hqStaff.token))
        ).status,
      ).toBe(403);
    }
    // no tick: refused everywhere, even in their own hospital
    expect((await upload(hqStaffNoTick.token, hospitalA, 'TESTS', file)).status).toBe(403);
    expect(
      (
        await http()
          .get(`${base(hospitalA)}/readiness`)
          .set(auth(hqStaffNoTick.token))
      ).status,
    ).toBe(403);
    // a hospital token never reaches an HQ route; nor does a call without a token
    expect(
      (
        await http()
          .get(`${base(hospitalA)}/readiness`)
          .set(auth(hospitalToken))
      ).status,
    ).toBe(401);
    expect((await http().get(`${base(hospitalA)}/readiness`)).status).toBe(401);
    // HQ Staff cannot approve a batch of a hospital they do not work on, by its id
    const mine = await owner.importBatch.findFirstOrThrow({ where: { tenantId: hospitalA } });
    expect(
      (
        await http()
          .post(`${base(hospitalB)}/${mine.id}/approve`)
          .set(auth(hqStaff.token))
      ).status,
    ).toBe(403);
    expect(
      (
        await http()
          .post(`${base(hospitalB)}/${mine.id}/approve`)
          .set(auth(hqAdmin.token))
      ).status,
    ).toBe(404);
    // no hospital person is needed as an author any more: a hospital without a Super Admin takes an upload too
    const noAdmin = await upload(hqAdmin.token, noAdminHospital, 'TESTS', file);
    expect(noAdmin.status).toBe(202);
  });

  it('files are checked like the hospital screen: bad bytes, odd ids and a missing file are refused', async () => {
    const bad = await http()
      .post(`${base(hospitalA)}/TESTS/upload`)
      .set(auth(hqAdmin.token))
      .attach('file', Buffer.from('not an excel file'), { filename: 'x.xlsx', contentType: XLSX });
    expect(bad.status).toBe(400);
    expect(
      (
        await http()
          .post(`${base(hospitalA)}/TESTS/upload`)
          .set(auth(hqAdmin.token))
      ).status,
    ).toBe(400);
    expect(
      (
        await http()
          .get(`${base('a%20b')}/readiness`)
          .set(auth(hqAdmin.token))
      ).status,
    ).toBe(400);
    expect(
      (
        await http()
          .get(`${base(hospitalA)}/bad%20id`)
          .set(auth(hqAdmin.token))
      ).status,
    ).toBe(400);
  });
});
