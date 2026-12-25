import type { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { ipdKit, type IpdCast } from '../../database/ipd-test-kit';

prepareTestEnv();

// payments, refunds and receipts are stamped by the database, so the app clock starts at the real time
const NOW = new Date();
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(NOW);

/** The Billing area: the report's filters, the dashboard's refunds, the module check and the two new lists. */
describe('Billing area (HTTP, hospigo_test)', () => {
  jest.setTimeout(240_000);

  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  const ipd = ipdKit(
    () => app,
    owner,
    () => kit,
    () => clock.now(),
  );
  const { post, otherPost, key, admit, deposit, opdBill } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const get = (url: string, token: string) =>
    request(app.getHttpServer())
      .get(url)
      .set({ Authorization: `Bearer ${token}` });
  const person = async (
    h: KitHospital,
    name: string,
    permissions: string[],
    branch: string = h.main,
  ) => (await kit.person(h, name, [branch], { permissions, scope: 'BRANCH' })).token(branch);
  const report = (token: string, extra = '') =>
    get(`/opd/reports/daily-collection?date=${TODAY}${extra}`, token);
  const binary = (url: string, token: string) =>
    get(url, token)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });

  /** Switches one module on or off for a branch (the hospital is subscribed to it first). */
  async function setModule(h: KitHospital, branchId: string, code: string, on: boolean) {
    const mod = await owner.module.upsert({
      where: { code },
      create: { code, name: code },
      update: { isActive: true },
    });
    await owner.hospitalModuleSubscription.upsert({
      where: { tenantId_moduleId: { tenantId: h.tenant, moduleId: mod.id } },
      create: { tenantId: h.tenant, moduleId: mod.id },
      update: {},
    });
    await owner.branchModule.upsert({
      where: {
        tenantId_branchId_moduleId: { tenantId: h.tenant, branchId, moduleId: mod.id },
      },
      create: { tenantId: h.tenant, branchId, moduleId: mod.id, enabledByIndigo: on },
      update: { enabledByIndigo: on, restrictedByHospital: false },
    });
  }

  // ----------------------------------------------------------------- step 1: visits and filters

  describe('the report filters and the visit numbers', () => {
    let c: IpdCast;
    let reader = '';
    let doctorCode = '';

    beforeAll(async () => {
      c = await ipd.hospital('BV');
      const a = await admit(c, 0);
      await opdBill(c, a.patientId);
      reader = await person(c.h, 'books', ['opd.reports.read']);
      doctorCode = (await owner.doctorProfile.findUniqueOrThrow({ where: { id: c.doctorId } }))
        .code;
      await owner.chargeItem.create({
        data: { tenantId: c.h.tenant, code: 'CBC', name: 'Blood count', kind: 'INVESTIGATION' },
      });
    });

    it('keeps the visits without a filter and with a doctor filter', async () => {
      for (const extra of ['', `&doctor=${doctorCode}`]) {
        const body = (await report(reader, extra).expect(200)).body;
        expect(body.counts).toEqual({ visits: 1, visitsCancelled: 0, bills: 1 });
        expect(body.byDoctor.map((r: { visits: number }) => r.visits)).toEqual([1]);
      }
    });

    it.each([
      ['paymentMode=CASH', 1, 1],
      ['paymentMode=UPI', 0, 0],
      ['billType=CONSULTATION', 1, 1],
      ['billType=IPD_DEPOSIT', 0, 0],
      ['test=CBC', 0, 0],
      [`paymentMode=UPI&billType=CONSULTATION`, 0, 0],
    ])(
      'with %s says nothing about visits: no card, no column, no visit-only row; %i bills',
      async (filter, bills, rows) => {
        const body = (await report(reader, `&${filter}`).expect(200)).body;
        expect(body.counts).toEqual({ visits: null, visitsCancelled: null, bills });
        expect(body.byDoctor).toHaveLength(rows);
        expect(body.byDoctor.every((r: object) => !('visits' in r))).toBe(true);
      },
    );

    it('leaves the visit column out of the CSV and the Excel file', async () => {
      const url = (kind: string, extra: string) =>
        `/opd/reports/daily-collection.${kind}?date=${TODAY}${extra}`;
      const plain = (await get(url('csv', ''), reader).expect(200)).text.split('\r\n');
      expect(plain[0]).toContain(',visits,');
      const csv = (await get(url('csv', '&paymentMode=CASH'), reader).expect(200)).text
        .trim()
        .split('\r\n');
      expect(csv[0]).not.toContain('visits');
      const width = csv[0]!.split(',').length;
      expect(csv.every((line) => line.split(',').length === width)).toBe(true);

      for (const [extra, shown] of [
        ['', true],
        ['&paymentMode=CASH', false],
      ] as const) {
        const file = await binary(url('xlsx', extra), reader).expect(200);
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(file.body as ExcelJS.Buffer);
        const labels = book.getWorksheet('Summary')!.getColumn(1).values.map(String);
        expect(labels.includes('Visits')).toBe(shown);
        const heads = book.getWorksheet('By doctor')!.getRow(1).values as unknown[];
        expect(heads.includes('Visits')).toBe(shown);
      }
    });
  });

  // ----------------------------------------------------------------- step 2: the dashboard

  it('takes refunds off "collected today" and the 14-day chart, matching the report', async () => {
    const c = await ipd.hospital('BD');
    const a = await admit(c, 0);
    const made = await opdBill(c, a.patientId);
    const summary = async () => (await get('/dashboard/summary', c.admin).expect(200)).body;
    expect((await summary()).today.collectionPaise).toBe(made.totalPaise);

    const asked = await otherPost(`/opd/bills/${made.billId}/refund-requests`, made.desk, {
      amountPaise: 10_000,
      reason: 'Money back',
      idempotencyKey: key(),
    }).expect(201);
    // a request is not money given back
    expect((await summary()).today.collectionPaise).toBe(made.totalPaise);
    await otherPost(`/opd/refund-requests/${asked.body.request.id}/approve`, c.admin).expect(200);

    const after = await summary();
    expect(after.today.collectionPaise).toBe(made.totalPaise - 10_000);
    expect(after.trend.at(-1)).toMatchObject({
      date: TODAY,
      collectionPaise: made.totalPaise - 10_000,
    });
    const day = (await report(c.admin).expect(200)).body;
    expect(day.totals.netPaise).toBe(after.today.collectionPaise);
  });

  it('names each busy doctor with the code the collection report filters by', async () => {
    const c = await ipd.hospital('BZ');
    await opdBill(c, (await admit(c, 0)).patientId);
    const [top] = (await get('/dashboard/summary', c.admin).expect(200)).body.topDoctors;
    const opened = (await report(c.admin, `&doctor=${top.doctorCode}`).expect(200)).body;
    expect(opened.byDoctor).toEqual([expect.objectContaining({ key: top.doctorCode })]);
  });

  // ----------------------------------------------------------------- step 3: the module check

  describe('the daily collection opens with any module that takes money, and nothing else changes', () => {
    const MONEY = ['OPD', 'IPD', 'RADIOLOGY', 'PHARMACY'];
    let h: KitHospital;
    let reader = '';
    let other = '';
    const URLS = [
      '/opd/reports/filters',
      `/opd/reports/daily-collection?date=${TODAY}`,
      `/opd/reports/daily-collection.csv?date=${TODAY}`,
      `/opd/reports/daily-collection.xlsx?date=${TODAY}`,
    ];

    beforeAll(async () => {
      h = await kit.hospital('BM');
      reader = await person(h, 'books', ['opd.reports.read']);
      other = await person(h, 'desk', ['opd.billing.read']);
    });

    const only = async (branchId: string, codes: string[]) => {
      for (const code of [...MONEY, 'LAB']) {
        await setModule(h, branchId, code, codes.includes(code));
      }
    };

    it.each(MONEY)('with only %s on, the report opens for the report right alone', async (code) => {
      await only(h.main, [code]);
      for (const url of URLS) {
        await get(url, reader).expect(200);
        await get(url, other).expect(403);
      }
    });

    it('with none of them on (another module does not count), it is refused', async () => {
      await only(h.main, ['LAB']);
      for (const url of URLS) {
        const res = await get(url, reader).expect(403);
        expect(res.body.code).toBe('MODULE_OFF');
      }
    });

    it('takes every pair and all four together', async () => {
      for (const [i, first] of MONEY.entries()) {
        for (const second of MONEY.slice(i + 1)) {
          await only(h.main, [first, second]);
          await report(reader).expect(200);
        }
      }
      await only(h.main, MONEY);
      await report(reader).expect(200);
    });

    it('covers each branch by its own modules, and still asks for hospital-wide access', async () => {
      const c = await kit.cast(h);
      await only(h.main, ['IPD']);
      await only(h.east, ['RADIOLOGY']);
      const both = (await report(c.admin, '&branch=ALL').expect(200)).body;
      expect(both.branches.map((b: { code: string }) => b.code).sort()).toEqual(['EAST', 'MAIN']);
      expect((await report(reader, '&branch=ALL').expect(403)).body.code).toBe(
        'REPORT_SCOPE_FORBIDDEN',
      );
      await report(reader, `&branch=${h.east}`).expect(403);

      await only(h.east, ['LAB']);
      const one = (await report(c.admin, '&branch=ALL').expect(200)).body;
      expect(one.branches.map((b: { code: string }) => b.code)).toEqual(['MAIN']);
      await report(c.admin, `&branch=${h.east}`).expect(403);
    });
  });

  // ----------------------------------------------------------------- step 5: consultation bills

  describe('the list of consultation bills', () => {
    let c: IpdCast;
    let billReader = '';
    let billId = '';
    let total = 0;
    let uhid = '';
    let name = '';

    beforeAll(async () => {
      c = await ipd.hospital('BC');
      const a = await admit(c, 0);
      const made = await opdBill(c, a.patientId);
      billId = made.billId;
      total = made.totalPaise;
      billReader = await person(c.h, 'billr', ['opd.billing.read']);
      const patient = await owner.patient.findUniqueOrThrow({ where: { id: a.patientId } });
      uhid = patient.uhid;
      name = patient.name;
    });

    const list = (token: string, query = '') => get(`/opd/consultation-bills${query}`, token);

    it('shows the bill with its patient and money to who reads bills', async () => {
      const body = (await list(billReader).expect(200)).body;
      expect(body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
      expect(body.items[0]).toMatchObject({
        id: billId,
        paidPaise: total,
        refundedPaise: 0,
        patient: { uhid, name },
        doctorName: expect.any(String),
      });
      expect(body.items[0].receiptNumbers).toHaveLength(1);
    });

    it('searches by name, UHID, bill and receipt number, and pages', async () => {
      const first = (await list(billReader).expect(200)).body.items[0];
      for (const q of [name, uhid, first.billNumber, first.receiptNumbers[0]]) {
        const found = (await list(billReader, `?q=${encodeURIComponent(q)}`).expect(200)).body;
        expect({ q, total: found.total }).toEqual({ q, total: 1 });
      }
      expect((await list(billReader, '?q=nobody-here').expect(200)).body.items).toEqual([]);
      expect((await list(billReader, '?page=2').expect(200)).body.items).toEqual([]);
      await list(billReader, '?page=999999999999999999&pageSize=-1&q=a&q=b').expect(200);
    });

    it('sends nothing to who may not read bills, and nothing across branches or hospitals', async () => {
      for (const token of [c.doctor, c.nurse, c.reader, c.reception, c.nobody]) {
        const res = await list(token).expect(403);
        expect(JSON.stringify(res.body)).not.toContain(uhid);
      }
      await request(app.getHttpServer()).get('/opd/consultation-bills').expect(401);
      const east = await person(c.h, 'billeast', ['opd.billing.read'], c.h.east);
      expect((await list(east).expect(200)).body.items).toEqual([]);
      const stranger = await ipd.hospital('BCS');
      expect((await list(stranger.admin).expect(200)).body.items).toEqual([]);
    });

    it('writes an activity line with no name and no amount', async () => {
      await list(billReader, `?q=${encodeURIComponent(name)}`).expect(200);
      const lines = await owner.auditLog.findMany({
        where: { tenantId: c.h.tenant, action: 'CONSULTATION_BILLS_VIEW' },
      });
      expect(lines.length).toBeGreaterThan(0);
      const text = JSON.stringify(lines.map((l) => [l.entityId, l.entityLabel, l.metadata]));
      expect(text).not.toContain(name);
      expect(text).not.toContain(String(total));
    });

    it('is refused when OPD is off for the branch', async () => {
      await setModule(c.h, c.h.main, 'OPD', false);
      expect((await list(billReader).expect(403)).body.code).toBe('MODULE_OFF');
      await setModule(c.h, c.h.main, 'OPD', true);
    });
  });

  // ----------------------------------------------------------------- step 5: deposit receipts

  describe('the list of deposit receipts', () => {
    let c: IpdCast;
    let ipNumber = '';
    let admissionId = '';
    let patientName = '';

    beforeAll(async () => {
      c = await ipd.hospital('BR');
      const a = await admit(c, 1);
      ipNumber = a.ipNumber;
      admissionId = a.id;
      patientName = (await owner.patient.findUniqueOrThrow({ where: { id: a.patientId } })).name;
      // a consultation bill's receipt must not appear here
      await opdBill(c, a.patientId);
      await post(`admissions/${a.id}/deposits`, c.reception, deposit(500_000)).expect(201);
    });

    const list = (token: string, query = '') => get(`/ipd/deposit-receipts${query}`, token);

    it('shows each receipt with what was returned from it', async () => {
      const before = (await list(c.reception).expect(200)).body;
      expect(before).toMatchObject({ total: 1, page: 1, pageSize: 25 });
      expect(before.items[0]).toMatchObject({
        admissionId,
        ipNumber,
        amountPaise: 500_000,
        refundedPaise: 0,
        modes: ['Cash'],
        patient: { name: patientName },
      });

      const asked = await post(`admissions/${admissionId}/refund-requests`, c.reception, {
        amountPaise: 120_000,
        reason: 'Money back',
        idempotencyKey: key(),
      }).expect(201);
      await post(`refund-requests/${asked.body.id}/approve`, c.approver, {
        lines: [{ modeCode: 'CASH', amountPaise: 120_000 }],
      }).expect(200);
      const after = (await list(c.reception).expect(200)).body;
      expect(after.items[0]).toMatchObject({ amountPaise: 500_000, refundedPaise: 120_000 });
    });

    it('searches by IP number, receipt number and name', async () => {
      const first = (await list(c.reception).expect(200)).body.items[0];
      for (const q of [ipNumber, first.receiptNumber, patientName]) {
        const found = (await list(c.reception, `?q=${encodeURIComponent(q)}`).expect(200)).body;
        expect({ q, total: found.total }).toEqual({ q, total: 1 });
      }
      expect((await list(c.reception, '?q=nothing').expect(200)).body.total).toBe(0);
    });

    it('needs BOTH the admissions and the charges right', async () => {
      // reader and approver see money but not admissions; the nurse and doctor see admissions but no money
      for (const token of [c.reader, c.approver, c.nurse, c.doctor, c.nobody]) {
        const res = await list(token).expect(403);
        expect(JSON.stringify(res.body)).not.toContain(ipNumber);
      }
      await request(app.getHttpServer()).get('/ipd/deposit-receipts').expect(401);
    });

    it('stays in its branch and hospital, and is refused when IPD is off', async () => {
      expect((await list(c.receptionEast).expect(200)).body.total).toBe(0);
      const stranger = await ipd.hospital('BRS');
      expect((await list(stranger.reception).expect(200)).body.total).toBe(0);
      await setModule(c.h, c.h.main, 'IPD', false);
      expect((await list(c.reception).expect(403)).body.code).toBe('MODULE_OFF');
      await setModule(c.h, c.h.main, 'IPD', true);
    });

    it('writes an activity line with no name and no amount', async () => {
      await list(c.reception, `?q=${encodeURIComponent(patientName)}`).expect(200);
      const lines = await owner.auditLog.findMany({
        where: { tenantId: c.h.tenant, action: 'IPD_DEPOSIT_RECEIPTS_VIEW' },
      });
      expect(lines.length).toBeGreaterThan(0);
      const text = JSON.stringify(lines.map((l) => [l.entityId, l.entityLabel, l.metadata]));
      expect(text).not.toContain(patientName);
      expect(text).not.toContain('500000');
    });
  });
});
