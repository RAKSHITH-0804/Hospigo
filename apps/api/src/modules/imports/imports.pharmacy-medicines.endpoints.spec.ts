import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { AuthRedisService } from '../auth/auth-redis.service';
import {
  PHARMACIST_PERMISSIONS,
  PHARMACY_ADMIN_PERMISSIONS,
} from '../pharmacy-stock/pharmacy-roles';
import { ROLE_TEMPLATES } from '../staff/staff.config';
import { ImportsService } from './imports.service';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const OLD_HEAD = ['Code', 'Name', 'Composition', 'Form', 'Active'];
const NEW_HEAD = [
  ...OLD_HEAD,
  'Strength',
  'Unit',
  'Units per pack',
  'Manufacturer',
  'Schedule',
  'HSN code',
  'Reorder level',
  'Packs per box',
  'Pack unit',
  'Sold loose',
  'GST %',
  'Expiry stop months',
];

/**
 * Pharmacy P1-1: the MEDICINES Excel upload and the medicine export (HTTP, hospigo_test). An old file (five
 * columns) must still work, a blank cell on an existing medicine leaves it as it is, and bad values become
 * exceptions that are never saved. Pharmacy staff may upload medicines and nothing else.
 */
describe('Pharmacy medicines: Excel upload and export (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let imports: ImportsService;
  let kit: ReturnType<typeof createKit>;
  let A: KitHospital;
  let B: KitHospital;
  let t: {
    superAdmin: string;
    pharmacyAdmin: string;
    pharmacist: string;
    receptionist: string;
    nobody: string;
    adminB: string;
  };
  let seq = 0;
  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const code = (p = 'IM') => `${p}${Date.now().toString(36)}${(seq += 1)}`.toUpperCase();

  async function xlsx(rows: unknown[][]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Data');
    for (const row of rows) sheet.addRow(row.map((v) => (v === '' ? null : v)));
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  const send = (token: string, type: string, file: Buffer) =>
    http()
      .post(`/imports/${type}/upload`)
      .set(auth(token))
      .attach('file', file, { filename: 'list.xlsx', contentType: XLSX });

  async function uploaded(token: string, file: Buffer, type = 'MEDICINES') {
    const res = await send(token, type, file).expect(202);
    await imports.idle();
    return (await http().get(`/imports/${res.body.id}`).set(auth(token)).expect(200)).body as {
      id: string;
      status: string;
      totalRows: number;
      validRows: number;
      exceptionRows: number;
      postedRows: number;
    };
  }

  const rowsOf = async (token: string, id: string) =>
    (await http().get(`/imports/${id}/rows`).set(auth(token)).expect(200)).body.items as Array<{
      rowNumber: number;
      status: string;
      action: string | null;
      reason: string | null;
      field: string | null;
    }>;

  async function post(token: string, id: string) {
    await http().post(`/imports/${id}/approve`).set(auth(token)).expect(200);
    await http().post(`/imports/${id}/post`).set(auth(token)).expect(202);
    await imports.idle();
    return (await http().get(`/imports/${id}`).set(auth(token)).expect(200)).body as {
      status: string;
      postedRows: number;
    };
  }

  const row = (c: string) =>
    owner.medicine.findUniqueOrThrow({ where: { tenantId_code: { tenantId: A.tenant, code: c } } });

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    imports = app.get(ImportsService);
    app.get(AuthRedisService).setKeyPrefix(`pharm-imp-${Date.now()}:`);
    kit = createKit(owner, booted.tokens);
    A = await kit.hospital('PIA');
    B = await kit.hospital('PIB');
    const pharmacy = await owner.module.findUniqueOrThrow({ where: { code: 'PHARMACY' } });
    for (const h of [A, B]) {
      await owner.hospitalModuleSubscription.create({
        data: { tenantId: h.tenant, moduleId: pharmacy.id },
      });
      await owner.branchModule.create({
        data: {
          tenantId: h.tenant,
          branchId: h.main,
          moduleId: pharmacy.id,
          enabledByIndigo: true,
        },
      });
    }
    const role = (permissions: readonly string[]) => ({ permissions, scope: 'BRANCH' as const });
    const pharmacist = await kit.person(A, 'pharm', [A.main], role(PHARMACIST_PERMISSIONS));
    const pharmacyAdmin = await kit.person(A, 'padm', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const receptionist = await kit.person(
      A,
      'rec',
      [A.main],
      role(ROLE_TEMPLATES.find((x) => x.key === 'RECEPTIONIST')!.permissions),
    );
    const castA = await kit.cast(A);
    const castB = await kit.cast(B);
    t = {
      superAdmin: castA.admin,
      pharmacyAdmin: pharmacyAdmin.token(A.main),
      pharmacist: pharmacist.token(A.main),
      receptionist: receptionist.token(A.main),
      nobody: castA.nobody,
      adminB: castB.admin,
    };
  });

  afterAll(async () => {
    await imports.idle();
    await app.close();
    await owner.$disconnect();
  });

  describe('who may upload', () => {
    it('refuses every route with no token (401)', async () => {
      const file = await xlsx([OLD_HEAD, [code(), 'x']]);
      expect((await http().get('/imports/templates/MEDICINES')).status).toBe(401);
      expect((await send('x', 'MEDICINES', file)).status).toBe(401);
    });

    it('Pharmacy staff with masters.write (PharmacyAdmin) and OPD admins may upload medicines', async () => {
      for (const token of [t.pharmacyAdmin, t.superAdmin]) {
        const file = await xlsx([OLD_HEAD, [code(), 'Allowed']]);
        expect((await http().get('/imports/templates/MEDICINES').set(auth(token))).status).toBe(
          200,
        );
        expect((await send(token, 'MEDICINES', file)).status).toBe(202);
      }
      await imports.idle();
    });

    it('Pharmacy off for the branch: a Pharmacy-only person is refused, an OPD admin there still uploads', async () => {
      const east = await kit.person(A, 'padm-east', [A.east], {
        permissions: PHARMACY_ADMIN_PERMISSIONS,
        scope: 'BRANCH',
      });
      const pharmacyOnly = east.token(A.east);
      for (const res of [
        await http().get('/imports/templates/MEDICINES').set(auth(pharmacyOnly)),
        await send(pharmacyOnly, 'MEDICINES', await xlsx([OLD_HEAD, [code(), 'Off']])),
        await http().get('/imports').set(auth(pharmacyOnly)),
      ]) {
        expect(res.status).toBe(403);
        // OPD is on there, so this is a plain refusal (MODULE_OFF is said only when every way in is off)
        expect(res.body.code).toBeUndefined();
      }
      const opdAdminEast = await kit.person(A, 'sa-east', [A.east], {
        roleId: A.superAdminRoleId,
        scope: 'BRANCH',
      });
      const res = await http()
        .get('/imports/templates/MEDICINES')
        .set(auth(opdAdminEast.token(A.east)));
      expect(res.status).toBe(200);
    });

    it('a Pharmacist (read only), a receptionist and a person with no role are refused (403)', async () => {
      const file = await xlsx([OLD_HEAD, [code(), 'No']]);
      for (const token of [t.pharmacist, t.receptionist, t.nobody]) {
        expect((await http().get('/imports/templates/MEDICINES').set(auth(token))).status).toBe(
          403,
        );
        expect((await send(token, 'MEDICINES', file)).status).toBe(403);
        expect((await http().get('/imports').set(auth(token))).status).toBe(403);
      }
    });

    it('Pharmacy staff may NOT use the OPD lists (tests and doctor fees): template and upload are 403', async () => {
      const file = await xlsx([
        ['Code', 'Name', 'Price'],
        [code(), 'A test', 100],
      ]);
      for (const type of ['TESTS', 'DOCTOR_FEES']) {
        expect(
          (await http().get(`/imports/templates/${type}`).set(auth(t.pharmacyAdmin))).status,
        ).toBe(403);
        expect((await send(t.pharmacyAdmin, type, file)).status).toBe(403);
      }
    });

    it('a Pharmacy-only person sees only medicine batches, and cannot open or post an OPD batch', async () => {
      const opdBatch = await uploaded(
        t.superAdmin,
        await xlsx([
          ['Code', 'Name', 'Price'],
          [code('T'), 'Lab test', 100],
        ]),
        'TESTS',
      );
      const medBatch = await uploaded(t.superAdmin, await xlsx([OLD_HEAD, [code(), 'Visible']]));
      const list = await http().get('/imports').set(auth(t.pharmacyAdmin)).expect(200);
      const ids = (list.body.items as Array<{ id: string; type: string }>).map((b) => b.id);
      expect(ids).toContain(medBatch.id);
      expect(ids).not.toContain(opdBatch.id);
      expect(
        (list.body.items as Array<{ type: string }>).every((b) => b.type === 'MEDICINES'),
      ).toBe(true);
      for (const res of await Promise.all([
        http().get(`/imports/${opdBatch.id}`).set(auth(t.pharmacyAdmin)),
        http().get(`/imports/${opdBatch.id}/rows`).set(auth(t.pharmacyAdmin)),
        http().post(`/imports/${opdBatch.id}/approve`).set(auth(t.pharmacyAdmin)),
        http().post(`/imports/${opdBatch.id}/post`).set(auth(t.pharmacyAdmin)),
        http().post(`/imports/${opdBatch.id}/cancel`).set(auth(t.pharmacyAdmin)),
      ])) {
        expect(res.status).toBe(403);
      }
    });

    it("another hospital cannot open this hospital's batch", async () => {
      const batch = await uploaded(t.pharmacyAdmin, await xlsx([OLD_HEAD, [code(), 'Mine']]));
      expect(
        (await http().get(`/imports/${batch.id}`).set(auth(t.adminB))).status,
      ).toBeGreaterThanOrEqual(403);
      expect(
        (await http().post(`/imports/${batch.id}/post`).set(auth(t.adminB))).status,
      ).toBeGreaterThanOrEqual(403);
    });
  });

  describe('the file', () => {
    it('the template carries the twelve new optional columns after the old five', async () => {
      const res = await http()
        .get('/imports/templates/MEDICINES')
        .set(auth(t.pharmacyAdmin))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as Buffer);
      const header = (wb.worksheets[0]!.getRow(1).values as unknown[]).slice(1);
      expect(header).toEqual(NEW_HEAD);
    });

    it('an OLD file (five columns) still works: creates with the defaults and leaves the new fields alone on update', async () => {
      const c1 = code();
      const c2 = code();
      const first = await uploaded(
        t.pharmacyAdmin,
        await xlsx([
          OLD_HEAD,
          [c1, 'Paracetamol 500', 'Paracetamol', 'Tablet', 'Yes'],
          [c2, 'Amoxicillin', 'Amoxicillin', 'Capsule', 'Yes'],
        ]),
      );
      expect(first).toMatchObject({ totalRows: 2, validRows: 2, exceptionRows: 0 });
      expect((await post(t.pharmacyAdmin, first.id)).postedRows).toBe(2);
      expect(await row(c1)).toMatchObject({
        unitsPerPack: 1,
        schedule: 'NONE',
        reorderLevel: 0,
        unit: null,
        strength: null,
      });

      // a user then edits the new fields by hand ...
      await owner.medicine.update({
        where: { tenantId_code: { tenantId: A.tenant, code: c1 } },
        data: {
          strength: '500 mg',
          unit: 'TABLET',
          unitsPerPack: 10,
          manufacturer: 'Acme',
          schedule: 'H',
          hsnCode: '3004',
          reorderLevel: 40,
        },
      });
      // ... and an old file comes again with a new name: only the name changes
      const second = await uploaded(
        t.pharmacyAdmin,
        await xlsx([OLD_HEAD, [c1, 'Paracetamol 650', 'Paracetamol', 'Tablet', 'Yes']]),
      );
      expect((await rowsOf(t.pharmacyAdmin, second.id)).map((r) => r.action)).toEqual(['UPDATE']);
      await post(t.pharmacyAdmin, second.id);
      expect(await row(c1)).toMatchObject({
        name: 'Paracetamol 650',
        strength: '500 mg',
        unit: 'TABLET',
        unitsPerPack: 10,
        manufacturer: 'Acme',
        schedule: 'H',
        hsnCode: '3004',
        reorderLevel: 40,
      });
    });

    it('an OLD file with the heading Pack size still reads it as the units per pack, and the new box and loose columns work', async () => {
      const c = code();
      const batch = await uploaded(
        t.pharmacyAdmin,
        await xlsx([
          ['Code', 'Name', 'Pack size', 'Packs per box', 'Pack unit', 'Sold loose'],
          [c, 'Old heading', 15, 10, 'strip', 'yes'],
        ]),
      );
      expect(batch).toMatchObject({ validRows: 1, exceptionRows: 0 });
      await post(t.pharmacyAdmin, batch.id);
      expect(await row(c)).toMatchObject({
        unitsPerPack: 15,
        packsPerBox: 10,
        packUnit: 'STRIP',
        canBeSoldLoose: true,
      });
    });

    it('a new medicine from a file is sold loose when its pack holds several units; an existing one keeps its setting', async () => {
      const several = code();
      const single = code();
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([
              ['Code', 'Name', 'Units per pack'],
              [several, 'Several', 10],
              [single, 'Single', 1],
            ]),
          )
        ).id,
      );
      expect((await row(several)).canBeSoldLoose).toBe(true);
      expect((await row(single)).canBeSoldLoose).toBe(false);
      // sold loose switched off by hand stays off when the file does not mention it
      await owner.medicine.update({
        where: { tenantId_code: { tenantId: A.tenant, code: several } },
        data: { canBeSoldLoose: false },
      });
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([
              ['Code', 'Name', 'Units per pack'],
              [several, 'Several', 12],
            ]),
          )
        ).id,
      );
      expect(await row(several)).toMatchObject({ unitsPerPack: 12, canBeSoldLoose: false });
      // a file that moves an existing medicine to one unit per pack switches loose off by itself
      await owner.medicine.update({
        where: { tenantId_code: { tenantId: A.tenant, code: several } },
        data: { canBeSoldLoose: true },
      });
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([
              ['Code', 'Name', 'Units per pack'],
              [several, 'Several', 1],
            ]),
          )
        ).id,
      );
      expect(await row(several)).toMatchObject({ unitsPerPack: 1, canBeSoldLoose: false });
    });

    it('bad box and loose values become exceptions', async () => {
      const mk = (patch: Record<number, unknown>) => {
        const base: unknown[] = [code(), 'Bad box', 10, '', '', ''];
        for (const [i, v] of Object.entries(patch)) base[Number(i)] = v;
        return base;
      };
      const cases: Array<[unknown[], string, string]> = [
        [mk({ 3: 0 }), 'packsPerBox', 'PACKS_PER_BOX_INVALID'],
        [mk({ 3: 2.5 }), 'packsPerBox', 'PACKS_PER_BOX_INVALID'],
        [mk({ 4: 'bucket' }), 'packUnit', 'PACK_UNIT_INVALID'],
        [mk({ 5: 'maybe' }), 'canBeSoldLoose', 'LOOSE_INVALID'],
        [[code(), 'Single loose', 1, '', '', 'Yes'], 'canBeSoldLoose', 'LOOSE_NEEDS_MANY_UNITS'],
      ];
      const batch = await uploaded(
        t.pharmacyAdmin,
        await xlsx([
          ['Code', 'Name', 'Units per pack', 'Packs per box', 'Pack unit', 'Sold loose'],
          ...cases.map((c) => c[0]),
        ]),
      );
      expect(batch).toMatchObject({ validRows: 0, exceptionRows: cases.length });
      const rows = await rowsOf(t.pharmacyAdmin, batch.id);
      cases.forEach(([, field, reason], i) => {
        expect({ field: rows[i]!.field, reason: rows[i]!.reason }).toEqual({ field, reason });
      });
    });

    it('a medicine that already has stock keeps its pack structure: a changed pack is an exception, a name change still saves', async () => {
      const c = code();
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([
              ['Code', 'Name', 'Units per pack', 'Packs per box'],
              [c, 'Stocked', 10, 4],
            ]),
          )
        ).id,
      );
      const med = await row(c);
      await owner.pharmacyStockBatch.create({
        data: {
          tenantId: A.tenant,
          branchId: A.main,
          medicineId: med.id,
          batchNumber: `IMP${Date.now().toString(36)}`.toUpperCase(),
          expiryDate: new Date('2031-01-31T00:00:00Z'),
          unitsPerPack: 10,
          packsPerBox: 4,
          costPerPackPaise: 100,
          mrpPerPackPaise: 200,
        },
      });
      const header = ['Code', 'Name', 'Units per pack', 'Packs per box'];
      const changed = await uploaded(t.pharmacyAdmin, await xlsx([header, [c, 'Stocked', 20, 4]]));
      expect(changed).toMatchObject({ validRows: 0, exceptionRows: 1 });
      const rows = await rowsOf(t.pharmacyAdmin, changed.id);
      expect({ field: rows[0]!.field, reason: rows[0]!.reason }).toEqual({
        field: 'unitsPerPack',
        reason: 'PACK_STRUCTURE_LOCKED',
      });
      const boxChanged = await uploaded(
        t.pharmacyAdmin,
        await xlsx([header, [c, 'Stocked', 10, 5]]),
      );
      expect((await rowsOf(t.pharmacyAdmin, boxChanged.id))[0]).toMatchObject({
        field: 'packsPerBox',
        reason: 'PACK_STRUCTURE_LOCKED',
      });
      const fine = await uploaded(
        t.pharmacyAdmin,
        await xlsx([header, [c, 'Stocked renamed', 10, 4]]),
      );
      expect(fine).toMatchObject({ validRows: 1, exceptionRows: 0 });
      await post(t.pharmacyAdmin, fine.id);
      expect(await row(c)).toMatchObject({
        name: 'Stocked renamed',
        unitsPerPack: 10,
        packsPerBox: 4,
      });
    });

    it('a new file creates with every column, accepts letter case, numbers as text, and a code made of digits', async () => {
      const c = code();
      const batch = await uploaded(
        t.pharmacyAdmin,
        await xlsx([
          NEW_HEAD,
          [
            c,
            'Cetirizine 10',
            'Cetirizine',
            'Tablet',
            'Yes',
            '10 mg',
            'tablet',
            '15',
            'Acme Labs',
            'h1',
            30049099,
            '25',
          ],
        ]),
      );
      expect(batch).toMatchObject({ validRows: 1, exceptionRows: 0 });
      await post(t.pharmacyAdmin, batch.id);
      expect(await row(c)).toMatchObject({
        strength: '10 mg',
        unit: 'TABLET',
        unitsPerPack: 15,
        manufacturer: 'Acme Labs',
        schedule: 'H1',
        hsnCode: '30049099',
        reorderLevel: 25,
        active: true,
      });
    });

    it('a blank cell on an existing medicine leaves the field as it is; a value changes it', async () => {
      const c = code();
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([
              NEW_HEAD,
              [c, 'Keep', '', '', 'Yes', '5 mg', 'ML', 20, 'Keeper', 'NARCOTIC', '1234', 9],
            ]),
          )
        ).id,
      );
      const blank = await uploaded(
        t.pharmacyAdmin,
        await xlsx([NEW_HEAD, [c, 'Keep', '', '', 'Yes', '', '', '', '', '', '', '']]),
      );
      expect((await rowsOf(t.pharmacyAdmin, blank.id)).map((r) => r.action)).toEqual(['NONE']);
      await post(t.pharmacyAdmin, blank.id).catch(() => undefined);
      expect(await row(c)).toMatchObject({
        strength: '5 mg',
        unit: 'ML',
        unitsPerPack: 20,
        manufacturer: 'Keeper',
        schedule: 'NARCOTIC',
        hsnCode: '1234',
        reorderLevel: 9,
      });

      const some = await uploaded(
        t.pharmacyAdmin,
        await xlsx([NEW_HEAD, [c, 'Keep', '', '', 'Yes', '', '', 25, '', '', '', 0]]),
      );
      expect((await rowsOf(t.pharmacyAdmin, some.id)).map((r) => r.action)).toEqual(['UPDATE']);
      await post(t.pharmacyAdmin, some.id);
      expect(await row(c)).toMatchObject({
        strength: '5 mg',
        unitsPerPack: 25,
        reorderLevel: 0,
        manufacturer: 'Keeper',
      });
    });

    it('bad values become exceptions with the field and a reason, and are never saved', async () => {
      const mk = (patch: Record<number, unknown>) => {
        const base: unknown[] = [code(), 'Bad one', '', '', 'Yes', '', '', '', '', '', '', ''];
        for (const [i, v] of Object.entries(patch)) base[Number(i)] = v;
        return base;
      };
      const cases: Array<[string, unknown[], string, string]> = [
        ['unit', mk({ 6: 'BUCKETS' }), 'unit', 'UNIT_INVALID'],
        ['pack size zero', mk({ 7: 0 }), 'unitsPerPack', 'UNITS_PER_PACK_INVALID'],
        ['pack size decimal', mk({ 7: 2.5 }), 'unitsPerPack', 'UNITS_PER_PACK_INVALID'],
        ['pack size negative', mk({ 7: -3 }), 'unitsPerPack', 'UNITS_PER_PACK_INVALID'],
        ['pack size text', mk({ 7: 'ten' }), 'unitsPerPack', 'UNITS_PER_PACK_INVALID'],
        ['schedule', mk({ 9: 'X' }), 'schedule', 'SCHEDULE_INVALID'],
        ['reorder negative', mk({ 11: -1 }), 'reorderLevel', 'REORDER_LEVEL_INVALID'],
        ['reorder decimal', mk({ 11: 1.5 }), 'reorderLevel', 'REORDER_LEVEL_INVALID'],
        ['strength too long', mk({ 5: 's'.repeat(61) }), 'strength', 'TOO_LONG'],
        ['manufacturer too long', mk({ 8: 'm'.repeat(121) }), 'manufacturer', 'TOO_LONG'],
        ['hsn too long', mk({ 10: 'h'.repeat(21) }), 'hsnCode', 'TOO_LONG'],
      ];
      const good = [code(), 'Good one', '', '', 'Yes', '', 'GM', 3, '', 'H', '', 1] as unknown[];
      const batch = await uploaded(
        t.pharmacyAdmin,
        await xlsx([NEW_HEAD, good, ...cases.map((c) => c[1])]),
      );
      expect(batch).toMatchObject({
        totalRows: cases.length + 1,
        validRows: 1,
        exceptionRows: cases.length,
      });
      const rows = await rowsOf(t.pharmacyAdmin, batch.id);
      const exceptions = rows.filter((r) => r.status === 'EXCEPTION');
      cases.forEach(([name, , field, reason], i) => {
        expect({ name, field: exceptions[i]!.field, reason: exceptions[i]!.reason }).toEqual({
          name,
          field,
          reason,
        });
      });
      await post(t.pharmacyAdmin, batch.id);
      expect(
        await owner.medicine.count({ where: { tenantId: A.tenant, code: good[0] as string } }),
      ).toBe(1);
      for (const [, r] of cases) {
        expect(
          await owner.medicine.count({ where: { tenantId: A.tenant, code: r[0] as string } }),
        ).toBe(0);
      }
    });

    it('GST % and Expiry stop months: a percent becomes basis points, 0 is a real 0%, a blank cell leaves it as it is, bad values are exceptions', async () => {
      const head = ['Code', 'Name', 'GST %', 'Expiry stop months'];
      const [c12, c0, c25, cBlank, cBad, cBig, cMonths] = [1, 2, 3, 4, 5, 6, 7].map(() =>
        code('G'),
      );
      const batch = await uploaded(
        t.pharmacyAdmin,
        await xlsx([
          head,
          [c12, 'Twelve', 12, 6],
          [c0, 'Zero', '0%', ''],
          [c25, 'Two and half', '2.5', 0],
          [cBlank, 'No GST given', '', ''],
          [cBad, 'Bad GST', 'twelve', ''],
          [cBig, 'Too big', 101, ''],
          [cMonths, 'Bad months', 5, 61],
        ]),
      );
      expect(batch).toMatchObject({ validRows: 4, exceptionRows: 3 });
      const rows = (await rowsOf(t.pharmacyAdmin, batch.id)).filter(
        (r) => r.status === 'EXCEPTION',
      );
      expect(rows.map((r) => [r.field, r.reason])).toEqual([
        ['gstRatePercent', 'GST_INVALID'],
        ['gstRatePercent', 'GST_INVALID'],
        ['expiryStopMonths', 'EXPIRY_STOP_INVALID'],
      ]);
      await post(t.pharmacyAdmin, batch.id);
      const get = async (c: string) =>
        owner.medicine.findFirstOrThrow({ where: { tenantId: A.tenant, code: c } });
      expect(await get(c12)).toMatchObject({ gstRateBp: 1200, expiryStopMonths: 6 });
      expect(await get(c0)).toMatchObject({ gstRateBp: 0, expiryStopMonths: null });
      expect(await get(c25)).toMatchObject({ gstRateBp: 250, expiryStopMonths: 0 });
      expect(await get(cBlank)).toMatchObject({ gstRateBp: null, expiryStopMonths: null });
      // a blank cell on an existing medicine leaves its GST alone; a value changes it
      const again = await uploaded(
        t.pharmacyAdmin,
        await xlsx([head, [c12, 'Twelve', '', ''], [c0, 'Zero', 18, '']]),
      );
      await post(t.pharmacyAdmin, again.id);
      expect(await get(c12)).toMatchObject({ gstRateBp: 1200, expiryStopMonths: 6 });
      expect(await get(c0)).toMatchObject({ gstRateBp: 1800 });
    });

    it('a formula in a new column is refused, and one bad row does not stop the good ones', async () => {
      const bad = code();
      const good = code();
      const batch = await uploaded(
        t.pharmacyAdmin,
        await xlsx([
          NEW_HEAD,
          [bad, 'Formula', '', '', 'Yes', { formula: '1+1' }],
          [good, 'Fine', '', '', 'Yes', '1 mg', 'MG', 2],
        ]),
      );
      expect(batch).toMatchObject({ validRows: 1, exceptionRows: 1 });
      expect((await rowsOf(t.pharmacyAdmin, batch.id))[0]).toMatchObject({
        status: 'EXCEPTION',
        reason: 'FORMULA_NOT_ALLOWED',
      });
    });

    it("a batch is saved for the uploader's hospital only", async () => {
      const c = code();
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([NEW_HEAD, [c, 'Only A', '', '', 'Yes', '', 'GM', 4]]),
          )
        ).id,
      );
      expect(await owner.medicine.count({ where: { tenantId: B.tenant, code: c } })).toBe(0);
      expect(await owner.medicine.count({ where: { tenantId: A.tenant, code: c } })).toBe(1);
    });
  });

  describe('export', () => {
    const exportOf = async (token: string) => {
      const res = await http()
        .get('/pharmacy/medicines/export')
        .set(auth(token))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      return res;
    };

    it('writes an Excel file with the same columns, this hospital only, and the file can be uploaded again unchanged', async () => {
      const c = code();
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([
              NEW_HEAD,
              [
                c,
                '=SUM(A1)',
                'Comp',
                'Tablet',
                'Yes',
                '1 mg',
                'TABLET',
                12,
                'Maker',
                'H1',
                '3004',
                6,
              ],
            ]),
          )
        ).id,
      );
      const inB = code('BONLY');
      await owner.medicine.create({ data: { tenantId: B.tenant, code: inB, name: 'B secret' } });

      const res = await exportOf(t.pharmacist);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('spreadsheetml');
      expect(res.headers['content-disposition']).toContain('medicines.xlsx');
      expect(res.headers['cache-control']).toBe('no-store');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as Buffer);
      const sheet = wb.worksheets[0]!;
      expect((sheet.getRow(1).values as unknown[]).slice(1)).toEqual(NEW_HEAD);
      const rows: string[][] = [];
      sheet.eachRow((r, n) => {
        if (n > 1) rows.push(NEW_HEAD.map((_, k) => r.getCell(k + 1).text));
      });
      const at = rows.findIndex((r) => r[0] === c);
      expect(rows[at]).toEqual([
        c,
        '=SUM(A1)',
        'Comp',
        'Tablet',
        'Yes',
        '1 mg',
        'TABLET',
        '12',
        'Maker',
        'H1',
        '3004',
        '6',
        '',
        '',
        'Yes',
        '',
        '',
      ]);
      expect(rows.some((r) => r[0] === inB)).toBe(false);
      // text starting with "=" stays text, never a formula
      expect(sheet.getCell(`B${at + 2}`).type).not.toBe(ExcelJS.ValueType.Formula);

      // round trip: the exported file uploaded again changes nothing
      const again = await uploaded(t.pharmacyAdmin, res.body as Buffer);
      expect(again.exceptionRows).toBe(0);
      const actions = (await rowsOf(t.pharmacyAdmin, again.id)).map((r) => r.action);
      expect(actions.every((a) => a === 'NONE')).toBe(true);
    });

    it('writes EVERY medicine, even when the list is longer than one read of the export', async () => {
      const tag = code('BIG');
      await owner.medicine.createMany({
        data: Array.from({ length: 2100 }, (_, i) => ({
          tenantId: B.tenant,
          code: `${tag}-${i}`,
          name: `Bulk ${tag} ${String(i).padStart(4, '0')}`,
        })),
      });
      const res = await exportOf(t.adminB);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as Buffer);
      const sheet = wb.worksheets[0]!;
      let bulk = 0;
      sheet.eachRow((r, n) => {
        if (n > 1 && r.getCell(1).text.startsWith(`${tag}-`)) bulk += 1;
      });
      expect(bulk).toBe(2100);
    });

    it('is refused with no token (401) and without masters.read (403)', async () => {
      expect((await http().get('/pharmacy/medicines/export')).status).toBe(401);
      for (const token of [t.receptionist, t.nobody]) {
        expect((await http().get('/pharmacy/medicines/export').set(auth(token))).status).toBe(403);
      }
    });
  });
});
