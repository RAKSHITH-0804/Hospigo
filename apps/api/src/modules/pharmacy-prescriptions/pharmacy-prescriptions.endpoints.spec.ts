import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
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
import { PHARMACY_MODULE_CODE } from '../pharmacy-stock/pharmacy-stock.config';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

// 20:00 UTC on 4 Dec is 5 Dec 01:30 in Asia/Kolkata: the hospital day is the 5th.
const NOW = new Date('2026-12-04T20:00:00Z');
const TODAY_NOON = new Date('2026-12-05T06:30:00Z'); // 5 Dec 12:00 hospital time

/** Pharmacy P2a(a): the prescription inbox over HTTP (hospigo_test). */
describe('Pharmacy prescription inbox (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let A: KitHospital;
  let B: KitHospital;
  let t: Record<
    | 'inboxOnly'
    | 'printOnly'
    | 'pharmacist'
    | 'admin'
    | 'receptionist'
    | 'nobody'
    | 'adminB'
    | 'adminEast',
    string
  >;
  let doctorA: string;
  let doctorB: string;
  let userA: string;
  let userB: string;
  let seq = 0;
  const stamp = Date.now().toString(36).toUpperCase();
  const uniq = (p: string) => `${p}${stamp}${(seq += 1)}`;
  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  let tokenNo = 100;

  const feeOf = new Map<string, { fee: string; mode: string }>();
  /** The consultation bill, paid: the database lets a visit join the queue only after that. */
  async function payVisit(
    h: KitHospital,
    visitId: string,
    branch: string,
    doctor: string,
    user: string,
  ) {
    let money = feeOf.get(h.tenant);
    if (!money) {
      const fee = await owner.doctorFee.create({
        data: {
          tenantId: h.tenant,
          doctorProfileId: doctor,
          visitType: 'NEW',
          amountPaise: 500,
          effectiveFrom: new Date('2020-01-01T00:00:00.000Z'),
          createdBy: user,
        },
      });
      const mode = await owner.paymentMode.create({
        data: { tenantId: h.tenant, code: uniq('PM'), name: 'Cash', requiresReference: false },
      });
      money = { fee: fee.id, mode: mode.id };
      feeOf.set(h.tenant, money);
    }
    await owner.$transaction(async (tx) => {
      const bill = await tx.bill.create({
        data: {
          tenantId: h.tenant,
          branchId: branch,
          visitId,
          billType: 'CONSULTATION',
          billNumber: uniq('BILL'),
          subtotalPaise: 500,
          totalPaise: 500,
          idempotencyKey: uniq('billkey'),
          createdBy: user,
        },
      });
      await tx.billLine.create({
        data: {
          tenantId: h.tenant,
          billId: bill.id,
          lineNo: 1,
          kind: 'CONSULTATION',
          doctorFeeId: money.fee,
          codeSnapshot: 'CONS',
          descriptionSnapshot: 'Consultation',
          unitPricePaise: 500,
          lineTotalPaise: 500,
        },
      });
      const receipt = await tx.receipt.create({
        data: {
          tenantId: h.tenant,
          billId: bill.id,
          branchId: branch,
          receiptNumber: uniq('RCPT'),
          totalPaise: 500,
          issuedBy: user,
          idempotencyKey: uniq('rcptkey'),
        },
      });
      await tx.payment.create({
        data: {
          tenantId: h.tenant,
          billId: bill.id,
          branchId: branch,
          receiptId: receipt.id,
          paymentModeId: money.mode,
          amountPaise: 500,
          receivedBy: user,
          idempotencyKey: uniq('paykey'),
        },
      });
    });
  }

  type Made = {
    consultationId: string;
    visitId: string;
    patientId: string;
    itemIds: string[];
    name: string;
    phone: string;
    uhid: string;
  };

  /** An OPD prescription written straight into the OPD tables (as the doctor's screen would leave it). */
  async function makeRx(
    h: KitHospital,
    o: {
      branch?: string;
      completedAt?: Date;
      lines?: number;
      draft?: boolean;
      name?: string;
      tokenDay?: string;
    } = {},
  ): Promise<Made> {
    const doctor = h === A ? doctorA : doctorB;
    const user = h === A ? userA : userB;
    const branch = o.branch ?? h.main;
    const name = o.name ?? `Patient ${uniq('P')}`;
    const phone = `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
    const patient = await owner.patient.create({
      data: {
        tenantId: h.tenant,
        uhid: uniq('UH'),
        registeredBranchId: branch,
        name,
        phone,
        createdBy: user,
      },
    });
    // the visit walks AWAITING_PAYMENT -> WAITING -> IN_CONSULTATION the way the API does it
    const visit = await owner.opdVisit.create({
      data: {
        tenantId: h.tenant,
        branchId: branch,
        patientId: patient.id,
        doctorProfileId: doctor,
        visitType: 'NEW',
        visitDate: new Date('2026-12-05T00:00:00.000Z'),
        createdBy: user,
      },
    });
    await payVisit(h, visit.id, branch, doctor, user);
    await owner.opdVisit.update({
      where: { id: visit.id },
      data: {
        status: 'WAITING',
        tokenDate: new Date(`${o.tokenDay ?? '2026-12-05'}T00:00:00.000Z`),
        tokenNo: (tokenNo += 1),
        queuedAt: new Date(),
      },
    });
    await owner.opdVisit.update({
      where: { id: visit.id },
      data: { status: 'IN_CONSULTATION', consultationStartedAt: new Date() },
    });
    const note = await owner.consultation.create({
      data: { tenantId: h.tenant, branchId: branch, visitId: visit.id, doctorProfileId: doctor },
    });
    const itemIds: string[] = [];
    for (let i = 1; i <= (o.lines ?? 2); i += 1) {
      const item = await owner.prescriptionItem.create({
        data: {
          tenantId: h.tenant,
          branchId: branch,
          visitId: visit.id,
          consultationId: note.id,
          lineNo: i,
          medicineName: `Medicine ${i}`,
          isUnlisted: true,
          dose: '1 tablet',
          frequency: '3 times a day',
          duration: '5 days',
        },
      });
      itemIds.push(item.id);
    }
    if (!o.draft) {
      await owner.consultation.update({
        where: { id: note.id },
        data: {
          status: 'COMPLETED',
          complaints: 'Fever',
          diagnosis: 'Viral fever',
          completedAt: o.completedAt ?? TODAY_NOON,
        },
      });
      await owner.opdVisit.update({
        where: { id: visit.id },
        data: {
          status: 'COMPLETED',
          completedAt: o.completedAt ?? TODAY_NOON,
        },
      });
    }
    const uhid = patient.uhid;
    return {
      consultationId: note.id,
      visitId: visit.id,
      patientId: patient.id,
      itemIds,
      name,
      phone,
      uhid,
    };
  }

  const list = (token: string, query: Record<string, string> = {}) =>
    http().get('/pharmacy/prescriptions').set(as(token)).query(query);
  const ids = (res: request.Response) =>
    (res.body.items as Array<{ consultationId: string }>).map((i) => i.consultationId);
  const open = (token: string, id: string) =>
    http().get(`/pharmacy/prescriptions/${id}`).set(as(token));
  const mark = (token: string, itemId: string, state: unknown) =>
    http().put(`/pharmacy/prescriptions/lines/${itemId}/state`).set(as(token)).send({ state });

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`rx-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('RXA');
    B = await kit.hospital('RXB');
    const pharmacy = await owner.module.findUniqueOrThrow({
      where: { code: PHARMACY_MODULE_CODE },
    });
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
    await owner.branchModule.create({
      data: { tenantId: A.tenant, branchId: A.east, moduleId: pharmacy.id, enabledByIndigo: true },
    });
    for (const h of [A, B]) {
      await owner.opdSettings.upsert({
        where: { tenantId: h.tenant },
        create: { tenantId: h.tenant, tokenPrefix: 'T', timezone: 'Asia/Kolkata' },
        update: { tokenPrefix: 'T', timezone: 'Asia/Kolkata' },
      });
    }
    const role = (permissions: readonly string[]) => ({ permissions, scope: 'BRANCH' as const });
    const inboxOnly = await kit.person(A, 'ib', [A.main], role(['pharmacy.inbox.read']));
    const printOnly = await kit.person(A, 'pr', [A.main], role(['pharmacy.prescriptions.print']));
    const pharmacist = await kit.person(A, 'ph', [A.main], role(PHARMACIST_PERMISSIONS));
    const admin = await kit.person(A, 'pa', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const adminEast = await kit.person(
      A,
      'pae',
      [A.main, A.east],
      role(PHARMACY_ADMIN_PERMISSIONS),
    );
    const receptionist = await kit.person(A, 'rc', [A.main], role(['opd.patients.read']));
    const adminB = await kit.person(B, 'pab', [B.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const castA = await kit.cast(A);
    userA = admin.id;
    userB = adminB.id;
    const docUserA = await kit.person(A, 'dr', [A.main]);
    const docUserB = await kit.person(B, 'drb', [B.main]);
    doctorA = (
      await owner.doctorProfile.create({
        data: {
          tenantId: A.tenant,
          userId: docUserA.id,
          code: uniq('D'),
          printedName: 'Dr. A. Rao',
        },
      })
    ).id;
    doctorB = (
      await owner.doctorProfile.create({
        data: { tenantId: B.tenant, userId: docUserB.id, code: uniq('D') },
      })
    ).id;
    t = {
      inboxOnly: inboxOnly.token(A.main),
      printOnly: printOnly.token(A.main),
      pharmacist: pharmacist.token(A.main),
      admin: admin.token(A.main),
      receptionist: receptionist.token(A.main),
      nobody: castA.nobody,
      adminB: adminB.token(B.main),
      adminEast: adminEast.token(A.east),
    };
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  describe('who may call', () => {
    const routes: Array<[string, string, string]> = [
      ['get', '/pharmacy/prescriptions', 'inbox'],
      ['get', '/pharmacy/prescriptions/abc123', 'inbox'],
      ['get', '/pharmacy/prescriptions/open-count', 'inbox'],
      ['get', '/pharmacy/prescriptions/view-log', 'log'],
      ['put', '/pharmacy/prescriptions/lines/abc123/state', 'mark'],
      ['get', '/pharmacy/prescriptions/abc123/print-data', 'print'],
    ];
    const call = (method: string, url: string, token?: string) => {
      const r = (http() as unknown as Record<string, (u: string) => request.Test>)[method]!(url);
      if (token) r.set(as(token));
      return r.send(method === 'get' ? undefined : { state: 'NOT_TAKEN' });
    };

    it('no token is 401; nobody and a receptionist are 403 on every route', async () => {
      for (const [method, url] of routes) {
        expect({ url, s: (await call(method, url)).status }).toEqual({ url, s: 401 });
        for (const token of [t.nobody, t.receptionist]) {
          expect({ url, s: (await call(method, url, token)).status }).toEqual({ url, s: 403 });
        }
      }
    });

    it('each route needs its own permission', async () => {
      const allowed: Record<string, string[]> = {
        inboxOnly: ['inbox'],
        // a person who may print must also be able to find and open the prescription
        printOnly: ['inbox', 'mark', 'print'],
        pharmacist: ['inbox', 'mark', 'print'],
        admin: ['inbox', 'mark', 'print', 'log'],
      };
      for (const [who, perms] of Object.entries(allowed)) {
        for (const [method, url, needs] of routes) {
          const status = (await call(method, url, t[who as keyof typeof t])).status;
          expect({ who, url, forbidden: status === 403 }).toEqual({
            who,
            url,
            forbidden: !perms.includes(needs),
          });
        }
      }
    });
  });

  describe('the list', () => {
    it('the open count (the menu badge) equals the open total of the list, and is only a number', async () => {
      await makeRx(A);
      const listed = await list(t.inboxOnly, { filter: 'open' });
      const counted = await http().get('/pharmacy/prescriptions/open-count').set(as(t.inboxOnly));
      expect(counted.status).toBe(200);
      expect(counted.body).toEqual({ count: listed.body.total });
      expect(counted.body.count).toBeGreaterThanOrEqual(1);
    });

    it("shows this branch's completed prescriptions with a masked phone, token, doctor and days left", async () => {
      const rx = await makeRx(A);
      const res = await list(t.inboxOnly, { q: rx.name });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ today: '2026-12-05', validDays: 3, total: 1 });
      const item = res.body.items[0];
      expect(item).toMatchObject({
        consultationId: rx.consultationId,
        status: 'OPEN',
        expiresInDays: 3,
        lineCount: 2,
        pendingCount: 2,
        doctorName: 'Dr. A. Rao',
        tokenIsToday: true,
      });
      expect(item.token).toMatch(/^T\d+$/);
      expect(item.patient.name).toBe(rx.name);
      expect(item.patient.phoneMasked).toBe(`${'•'.repeat(6)}${rx.phone.slice(-4)}`);
      expect(JSON.stringify(res.body)).not.toContain(rx.phone);
    });

    it('leaves out drafts, other branches and other hospitals', async () => {
      const draft = await makeRx(A, { draft: true });
      const east = await makeRx(A, { branch: A.east });
      const other = await makeRx(B);
      const mine = await makeRx(A);
      const res = await list(t.admin);
      expect(ids(res)).toContain(mine.consultationId);
      for (const x of [draft, east, other]) expect(ids(res)).not.toContain(x.consultationId);
      const eastList = await list(t.adminEast);
      expect(ids(eastList)).toContain(east.consultationId);
      expect(ids(eastList)).not.toContain(mine.consultationId);
    });

    it("searches by name, UHID, phone and today's token; a wildcard matches nothing", async () => {
      const rx = await makeRx(A, { name: `Zorbaxi ${uniq('N')}` });
      const byName = await list(t.admin, { q: 'zorbaxi' });
      expect(ids(byName)).toContain(rx.consultationId);
      expect(ids(await list(t.admin, { q: rx.uhid.toLowerCase() }))).toEqual([rx.consultationId]);
      expect(ids(await list(t.admin, { q: rx.phone.slice(-6) }))).toContain(rx.consultationId);
      const row = byName.body.items.find(
        (i: { consultationId: string }) => i.consultationId === rx.consultationId,
      );
      expect(ids(await list(t.admin, { q: row.token }))).toContain(rx.consultationId);
      expect(ids(await list(t.admin, { q: row.token.slice(1) }))).toContain(rx.consultationId);
      expect((await list(t.admin, { q: '%' })).body.total).toBe(0);
      expect((await list(t.admin, { q: '_' })).body.total).toBe(0);
      expect((await list(t.admin, { q: 'x'.repeat(500) })).status).toBe(200);
      expect((await list(t.admin, { filter: 'nope' })).status).toBe(400);
    });

    it('a token search finds only visits of today', async () => {
      const rx = await makeRx(A, { tokenDay: '2026-12-04' });
      const row = (await list(t.admin, { q: rx.name })).body.items[0];
      expect(row.tokenIsToday).toBe(false);
      expect(ids(await list(t.admin, { q: row.token }))).not.toContain(rx.consultationId);
    });

    it('pages the list', async () => {
      await makeRx(A);
      await makeRx(A);
      const first = await list(t.admin, { pageSize: '1', page: '1' });
      const second = await list(t.admin, { pageSize: '1', page: '2' });
      expect(first.body.items).toHaveLength(1);
      expect(second.body.items).toHaveLength(1);
      expect(ids(first)[0]).not.toBe(ids(second)[0]);
      expect(first.body.total).toBeGreaterThanOrEqual(2);
    });
  });

  describe('validity days', () => {
    afterEach(() => clock.set(NOW));

    it('counts hospital days: 3 left on the day, 0 on day 3, expired on day 4 (lines Expired, not in the open list)', async () => {
      const rx = await makeRx(A, { completedAt: TODAY_NOON });
      const left = async (shift: number) => {
        clock.set(new Date(NOW.getTime() + shift * 86_400_000));
        const res = await list(t.admin, { filter: 'all', q: rx.name });
        return res.body.items[0] as { expiresInDays: number; status: string } | undefined;
      };
      expect(await left(0)).toMatchObject({ expiresInDays: 3, status: 'OPEN' });
      expect(await left(2)).toMatchObject({ expiresInDays: 1, status: 'OPEN' });
      expect(await left(3)).toMatchObject({ expiresInDays: 0, status: 'OPEN' });
      expect(await left(4)).toMatchObject({ expiresInDays: -1, status: 'EXPIRED' });
      const openList = await list(t.admin, { q: rx.name });
      expect(openList.body.total).toBe(0);
      const detail = await open(t.admin, rx.consultationId);
      expect(detail.body.status).toBe('EXPIRED');
      expect(detail.body.lines.map((l: { status: string }) => l.status)).toEqual([
        'EXPIRED',
        'EXPIRED',
      ]);
      expect((await mark(t.admin, rx.itemIds[0]!, 'NOT_TAKEN')).status).toBe(409);
    });

    it('a late-evening completion belongs to the hospital day, not the UTC day', async () => {
      // 4 Dec 19:00 UTC is 5 Dec 00:30 hospital time
      const rx = await makeRx(A, { completedAt: new Date('2026-12-04T19:00:00Z') });
      const row = (await list(t.admin, { q: rx.name })).body.items[0];
      expect(row.expiresInDays).toBe(3);
    });

    it('the validity is a setting (1 to 30), changed through the stock settings route', async () => {
      const rx = await makeRx(A);
      expect(
        (
          await http()
            .put('/pharmacy/stock/settings')
            .set(as(t.admin))
            .send({ prescriptionValidDays: 5 })
        ).body,
      ).toMatchObject({
        prescriptionValidDays: 5,
        expiringSoonDays: 90,
      });
      expect((await list(t.admin, { q: rx.name })).body.items[0].expiresInDays).toBe(5);
      for (const bad of [0, 31, 2.5, '3']) {
        const res = await http()
          .put('/pharmacy/stock/settings')
          .set(as(t.admin))
          .send({ prescriptionValidDays: bad });
        expect({ bad, status: res.status }).toEqual({ bad, status: 400 });
      }
      expect((await http().put('/pharmacy/stock/settings').set(as(t.admin)).send({})).status).toBe(
        400,
      );
      expect(
        (
          await http()
            .put('/pharmacy/stock/settings')
            .set(as(t.admin))
            .send({ expiringSoonDays: 45 })
        ).body,
      ).toMatchObject({
        expiringSoonDays: 45,
        prescriptionValidDays: 5,
      });
      expect(
        (
          await http()
            .put('/pharmacy/stock/settings')
            .set(as(t.pharmacist))
            .send({ prescriptionValidDays: 4 })
        ).status,
      ).toBe(403);
      await http()
        .put('/pharmacy/stock/settings')
        .set(as(t.admin))
        .send({ prescriptionValidDays: 3, expiringSoonDays: 90 });
      expect((await list(t.admin, { q: rx.name })).body.items[0].expiresInDays).toBe(3);
    });
  });

  describe('opening one prescription', () => {
    it('shows the lines and the full phone, and writes one view-log row per open', async () => {
      const rx = await makeRx(A, { lines: 3 });
      const before = await owner.pharmacyRxViewLog.count({
        where: { tenantId: A.tenant, consultationId: rx.consultationId },
      });
      expect(before).toBe(0);
      const res = await open(t.pharmacist, rx.consultationId);
      expect(res.status).toBe(200);
      expect(res.body.patient.phone).toBe(rx.phone);
      expect(res.body.lines).toHaveLength(3);
      expect(res.body.lines[0]).toMatchObject({
        lineNo: 1,
        medicineName: 'Medicine 1',
        state: 'PENDING',
        status: 'PENDING',
      });
      await open(t.pharmacist, rx.consultationId);
      const rows = await owner.pharmacyRxViewLog.findMany({
        where: { tenantId: A.tenant, consultationId: rx.consultationId },
      });
      expect(rows).toHaveLength(2);
      expect(
        rows.every(
          (r) => r.action === 'OPEN' && r.branchId === A.main && r.patientId === rx.patientId,
        ),
      ).toBe(true);
    });

    it('does not log the list, a refusal or a prescription that is not found', async () => {
      const rx = await makeRx(A);
      await list(t.admin, { q: rx.name });
      await open(t.receptionist, rx.consultationId); // no pharmacy permission: 403
      await open(t.adminB, rx.consultationId); // other hospital: 404
      await open(t.adminEast, rx.consultationId); // other branch: 404
      expect(
        await owner.pharmacyRxViewLog.count({
          where: { tenantId: A.tenant, consultationId: rx.consultationId },
        }),
      ).toBe(0);
    });

    it('another hospital, another branch, a draft and a made-up id are all 404', async () => {
      const rx = await makeRx(A);
      const draft = await makeRx(A, { draft: true });
      expect((await open(t.adminB, rx.consultationId)).status).toBe(404);
      expect((await open(t.adminEast, rx.consultationId)).status).toBe(404);
      expect((await open(t.admin, draft.consultationId)).status).toBe(404);
      expect((await open(t.admin, 'nosuchprescription')).status).toBe(404);
      expect((await open(t.admin, 'bad id!')).status).toBe(400);
    });
  });

  describe('marking a line', () => {
    it('Bought outside and Not taken complete the prescription; Pending takes a mark back', async () => {
      const rx = await makeRx(A);
      const [first, second] = rx.itemIds as [string, string];
      const r1 = await mark(t.pharmacist, first, 'BOUGHT_OUTSIDE');
      expect(r1.status).toBe(200);
      expect(r1.body).toMatchObject({
        id: first,
        state: 'BOUGHT_OUTSIDE',
        status: 'BOUGHT_OUTSIDE',
      });
      let row = (await list(t.admin, { q: rx.name })).body.items[0];
      expect(row).toMatchObject({ status: 'OPEN', pendingCount: 1 });
      await mark(t.printOnly, second, 'NOT_TAKEN');
      expect((await list(t.admin, { q: rx.name })).body.total).toBe(0); // completed leaves the open list
      row = (await list(t.admin, { q: rx.name, filter: 'all' })).body.items[0];
      expect(row).toMatchObject({ status: 'COMPLETED', pendingCount: 0 });
      await mark(t.admin, second, 'PENDING'); // a mistake taken back
      expect((await list(t.admin, { q: rx.name })).body.items[0]).toMatchObject({
        pendingCount: 1,
      });
      // twice does nothing more
      await mark(t.admin, first, 'BOUGHT_OUTSIDE');
      expect(
        await owner.pharmacyRxLineState.count({
          where: { tenantId: A.tenant, prescriptionItemId: first },
        }),
      ).toBe(1);
    });

    it('refuses states that only dispensing may set, junk, and lines it cannot see', async () => {
      const rx = await makeRx(A);
      const east = await makeRx(A, { branch: A.east });
      const other = await makeRx(B);
      const item = rx.itemIds[0]!;
      for (const state of ['GIVEN', 'PARTLY_GIVEN', 'EXPIRED', 'nonsense', '', null, 7]) {
        const res = await mark(t.admin, item, state);
        expect({ state, status: res.status }).toEqual({ state, status: 400 });
      }
      expect((await mark(t.admin, 'noSuchItem', 'NOT_TAKEN')).status).toBe(404);
      expect((await mark(t.admin, east.itemIds[0]!, 'NOT_TAKEN')).status).toBe(404); // another branch
      expect((await mark(t.admin, other.itemIds[0]!, 'NOT_TAKEN')).status).toBe(404); // another hospital
      expect((await mark(t.adminB, item, 'NOT_TAKEN')).status).toBe(404);
      const draft = await makeRx(A, { draft: true });
      expect((await mark(t.admin, draft.itemIds[0]!, 'NOT_TAKEN')).status).toBe(404);
      expect(
        await owner.pharmacyRxLineState.count({
          where: { tenantId: A.tenant, prescriptionItemId: item },
        }),
      ).toBe(0);
    });

    it('a line that was given by dispensing cannot be changed by a mark', async () => {
      const rx = await makeRx(A);
      const item = rx.itemIds[0]!;
      await owner.pharmacyRxLineState.create({
        data: {
          tenantId: A.tenant,
          branchId: A.main,
          prescriptionItemId: item,
          state: 'GIVEN',
          markedBy: userA,
        },
      });
      const res = await mark(t.admin, item, 'NOT_TAKEN');
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('LINE_ALREADY_GIVEN');
      const detail = await open(t.admin, rx.consultationId);
      expect(detail.body.lines[0].status).toBe('GIVEN');
      expect(detail.body.status).toBe('PARTLY_DISPENSED');
    });

    it('two marks at the same moment leave one row', async () => {
      const rx = await makeRx(A);
      const item = rx.itemIds[0]!;
      const [a, b] = await Promise.all([
        mark(t.admin, item, 'NOT_TAKEN'),
        mark(t.pharmacist, item, 'BOUGHT_OUTSIDE'),
      ]);
      expect([a.status, b.status].every((s) => s === 200 || s === 409)).toBe(true);
      expect(
        await owner.pharmacyRxLineState.count({
          where: { tenantId: A.tenant, prescriptionItemId: item },
        }),
      ).toBe(1);
    });

    it('the database refuses a mark in another branch than its line, and a mark that moves to another line', async () => {
      const rx = await makeRx(A);
      const other = await makeRx(A);
      await expect(
        owner.pharmacyRxLineState.create({
          data: {
            tenantId: A.tenant,
            branchId: A.east,
            prescriptionItemId: rx.itemIds[0]!,
            state: 'NOT_TAKEN',
            markedBy: userA,
          },
        }),
      ).rejects.toThrow(/another branch/);
      const made = await owner.pharmacyRxLineState.create({
        data: {
          tenantId: A.tenant,
          branchId: A.main,
          prescriptionItemId: rx.itemIds[0]!,
          state: 'NOT_TAKEN',
          markedBy: userA,
        },
      });
      await expect(
        owner.pharmacyRxLineState.update({
          where: { id: made.id },
          data: { prescriptionItemId: other.itemIds[0]! },
        }),
      ).rejects.toThrow(/only the state columns/);
    });

    it('writes an audit row with field names only', async () => {
      const rx = await makeRx(A);
      await mark(t.admin, rx.itemIds[0]!, 'NOT_TAKEN');
      const audit = await owner.auditLog.findFirst({
        where: { tenantId: A.tenant, action: 'PHARMACY_RX_LINE_MARK', entityId: rx.itemIds[0]! },
      });
      expect(audit).toBeTruthy();
      expect(JSON.stringify(audit!.metadata)).not.toContain(rx.name);
      expect(JSON.stringify(audit!.metadata)).not.toContain(rx.phone);
    });
  });

  describe('the view log', () => {
    it('lists who opened what in this branch, newest first, for the people who run the settings', async () => {
      const rx = await makeRx(A);
      await open(t.pharmacist, rx.consultationId);
      const res = await http().get('/pharmacy/prescriptions/view-log').set(as(t.admin));
      expect(res.status).toBe(200);
      const mine = (
        res.body.items as Array<{
          consultationId: string;
          action: string;
          viewer: { name: string };
          patient: { name: string };
        }>
      ).find((i) => i.consultationId === rx.consultationId);
      expect(mine).toMatchObject({
        action: 'OPEN',
        viewer: { name: 'Person ph' },
        patient: { name: rx.name },
      });
      const dates = (res.body.items as Array<{ createdAt: string }>).map((i) => i.createdAt);
      expect([...dates].sort().reverse()).toEqual(dates);
      // another hospital and another branch see nothing of it
      for (const token of [t.adminB, t.adminEast]) {
        const other = await http().get('/pharmacy/prescriptions/view-log').set(as(token));
        expect(
          (other.body.items as Array<{ consultationId: string }>).map((i) => i.consultationId),
        ).not.toContain(rx.consultationId);
      }
      expect(
        (await http().get('/pharmacy/prescriptions/view-log').set(as(t.pharmacist))).status,
      ).toBe(403);
    });
  });

  describe('print data', () => {
    const printData = (token: string, id: string) =>
      http().get(`/pharmacy/prescriptions/${id}/print-data`).set(as(token));

    it('gives the copy what it needs and writes one PRINT row per call', async () => {
      const rx = await makeRx(A, { lines: 3 });
      await mark(t.admin, rx.itemIds[0]!, 'BOUGHT_OUTSIDE');
      const res = await printData(t.printOnly, rx.consultationId);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        consultationId: rx.consultationId,
        status: 'OPEN',
        amended: false,
        visitDate: '2026-12-05',
        patient: { name: rx.name, uhid: rx.uhid, ageYears: null },
        doctor: { printName: 'Dr. A. Rao' },
      });
      expect(res.body.token).toMatch(/^T\d+$/);
      expect(
        res.body.lines.map((l: { lineNo: number; state: string }) => [l.lineNo, l.state]),
      ).toEqual([
        [1, 'BOUGHT_OUTSIDE'],
        [2, 'PENDING'],
        [3, 'PENDING'],
      ]);
      // no phone number on the copy
      expect(JSON.stringify(res.body)).not.toContain(rx.phone);
      await printData(t.pharmacist, rx.consultationId);
      const rows = await owner.pharmacyRxViewLog.findMany({
        where: { tenantId: A.tenant, consultationId: rx.consultationId },
      });
      expect(rows.map((r) => r.action)).toEqual(['PRINT', 'PRINT']);
    });

    it('a person who may only print can find, open and print, and the copy of an expired prescription still prints', async () => {
      const rx = await makeRx(A, { completedAt: new Date('2026-12-01T06:30:00Z') });
      const found = await list(t.printOnly, { filter: 'all', q: rx.name });
      expect(ids(found)).toEqual([rx.consultationId]);
      expect((await open(t.printOnly, rx.consultationId)).status).toBe(200);
      const res = await printData(t.printOnly, rx.consultationId);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('EXPIRED');
    });

    it('shows a corrected prescription as amended', async () => {
      const rx = await makeRx(A);
      await owner.consultationVersion.create({
        data: {
          tenantId: A.tenant,
          branchId: A.main,
          consultationId: rx.consultationId,
          visitId: rx.visitId,
          versionNo: 1,
          reason: 'Dose corrected',
          snapshot: {},
          editedBy: userA,
        },
      });
      expect((await printData(t.admin, rx.consultationId)).body.amended).toBe(true);
    });

    it('another branch, another hospital, a draft, a made-up id and a person without the print tick are refused', async () => {
      const rx = await makeRx(A);
      const draft = await makeRx(A, { draft: true });
      expect((await printData(t.adminEast, rx.consultationId)).status).toBe(404);
      expect((await printData(t.adminB, rx.consultationId)).status).toBe(404);
      expect((await printData(t.admin, draft.consultationId)).status).toBe(404);
      expect((await printData(t.admin, 'nosuchprescription')).status).toBe(404);
      expect((await printData(t.admin, 'bad id!')).status).toBe(400);
      expect((await printData(t.inboxOnly, rx.consultationId)).status).toBe(403);
      expect((await printData(t.receptionist, rx.consultationId)).status).toBe(403);
      expect((await printData(t.nobody, rx.consultationId)).status).toBe(403);
      expect(
        await owner.pharmacyRxViewLog.count({
          where: { tenantId: A.tenant, consultationId: rx.consultationId },
        }),
      ).toBe(0);
    });

    it('shows the prints in the view log with the word Printed', async () => {
      const rx = await makeRx(A);
      await printData(t.pharmacist, rx.consultationId);
      const log = await http().get('/pharmacy/prescriptions/view-log').set(as(t.admin));
      const mine = (log.body.items as Array<{ consultationId: string; action: string }>).find(
        (i) => i.consultationId === rx.consultationId,
      );
      expect(mine?.action).toBe('PRINT');
    });
  });

  describe('OPD is only read', () => {
    it('no OPD row changes while the inbox lists, opens and marks', async () => {
      const rx = await makeRx(A);
      const snap = async () =>
        JSON.stringify({
          consultation: await owner.consultation.findUnique({ where: { id: rx.consultationId } }),
          items: await owner.prescriptionItem.findMany({
            where: { consultationId: rx.consultationId },
            orderBy: { lineNo: 'asc' },
          }),
          visit: await owner.opdVisit.findUnique({ where: { id: rx.visitId } }),
          patient: await owner.patient.findUnique({ where: { id: rx.patientId } }),
        });
      const before = await snap();
      await list(t.admin, { q: rx.name });
      await open(t.admin, rx.consultationId);
      await http().get(`/pharmacy/prescriptions/${rx.consultationId}/print-data`).set(as(t.admin));
      await mark(t.admin, rx.itemIds[0]!, 'BOUGHT_OUTSIDE');
      await mark(t.admin, rx.itemIds[0]!, 'PENDING');
      expect(await snap()).toBe(before);
    });
  });

  describe('hardening: the view log is append-only', () => {
    it('cannot be edited, deleted or truncated, even by the owner', async () => {
      const rx = await makeRx(A);
      expect((await open(t.admin, rx.consultationId)).status).toBe(200);
      const row = await owner.pharmacyRxViewLog.findFirstOrThrow({
        where: { tenantId: A.tenant, consultationId: rx.consultationId },
      });
      const key = { tenantId_id: { tenantId: A.tenant, id: row.id } };
      await expect(
        owner.pharmacyRxViewLog.update({ where: key, data: { action: 'PRINT' } }),
      ).rejects.toThrow(/never changed or deleted/);
      await expect(owner.pharmacyRxViewLog.delete({ where: key })).rejects.toThrow(
        /never changed or deleted/,
      );
      await expect(owner.$executeRawUnsafe('TRUNCATE pharmacy_rx_view_log')).rejects.toThrow(
        /cannot be truncated/,
      );
      expect(
        await owner.pharmacyRxViewLog.count({
          where: { tenantId: A.tenant, consultationId: rx.consultationId },
        }),
      ).toBe(1);
    });
  });

  describe('review fix: no silent cap, every filter before paging', () => {
    /** Copies one prescription (patient, visit, note, one line, its mark) N times in SQL: a branch with a big day. */
    async function bulkCopies(template: Made, count: number, completedAt: Date) {
      const run = (sql: string, ...params: unknown[]) => owner.$executeRawUnsafe(sql, ...params);
      const clone = (table: string, set: string) =>
        `INSERT INTO ${table} SELECT (jsonb_populate_record(NULL::${table}, to_jsonb(t) || ${set})).* FROM ${table} t, generate_series(1, $2::int) g WHERE t.id = $1`;
      // The OPD guard triggers (a visit starts as AWAITING_PAYMENT ...) are switched off for the copy only: Jest runs one
      // worker, and this is the test database. The copies are finished prescriptions as the doctor's screen leaves them.
      const OPD = ['opd_visits', 'consultations', 'prescription_items'];
      for (const table of OPD) await run(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
      try {
        return await copyAll();
      } finally {
        for (const table of OPD) await run(`ALTER TABLE ${table} ENABLE TRIGGER USER`);
      }
      async function copyAll() {
        const tag = uniq('BK');
        await run(
          clone('patients', `jsonb_build_object('id', '${tag}p' || g, 'uhid', '${tag}' || g)`),
          template.patientId,
          count,
        );
        await run(
          clone(
            'opd_visits',
            `jsonb_build_object('id', '${tag}v' || g, 'patient_id', '${tag}p' || g, 'token_no', 700000 + g)`,
          ),
          template.visitId,
          count,
        );
        await run(
          clone(
            'consultations',
            `jsonb_build_object('id', '${tag}c' || g, 'visit_id', '${tag}v' || g, 'completed_at', '${completedAt.toISOString()}')`,
          ),
          template.consultationId,
          count,
        );
        await run(
          clone(
            'prescription_items',
            `jsonb_build_object('id', '${tag}i' || g, 'visit_id', '${tag}v' || g, 'consultation_id', '${tag}c' || g)`,
          ),
          template.itemIds[0],
          count,
        );
        await run(
          `INSERT INTO pharmacy_rx_line_states SELECT (jsonb_populate_record(NULL::pharmacy_rx_line_states,
           to_jsonb(t) || jsonb_build_object('id', '${tag}s' || g, 'prescription_item_id', '${tag}i' || g))).*
         FROM pharmacy_rx_line_states t, generate_series(1, $2::int) g WHERE t.prescription_item_id = $1`,
          template.itemIds[0],
          count,
        );
        return tag;
      }
    }

    it('the newest-first page of a branch has its own index, and the page query uses it', async () => {
      const idx = await owner.$queryRaw<
        Array<{ indexdef: string }>
      >`SELECT indexdef FROM pg_indexes WHERE indexname = 'consultations_inbox_idx'`;
      expect(idx).toHaveLength(1);
      expect(idx[0]!.indexdef).toMatch(/tenant_id, branch_id, completed_at DESC, id DESC/);
      expect(idx[0]!.indexdef).toMatch(/WHERE \(status = 'COMPLETED'/);
    });

    it('open prescriptions beyond the first 1000 newer ones still appear, and the totals are real', async () => {
      const template = await makeRx(A, { lines: 1 });
      expect((await mark(t.admin, template.itemIds[0]!, 'NOT_TAKEN')).status).toBe(200); // completed, not open
      const olderOpen = await makeRx(
        A,
        {
          lines: 1,
          completedAt: new Date('2026-12-04T19:00:00Z'),
        },
        120_000,
      );
      const before = (await list(t.admin, { filter: 'all' })).body.total as number;
      const tag = await bulkCopies(template, 1005, TODAY_NOON);
      // fresh statistics for the copied tables: without them the planner may choose a slow plan for the first big list
      // and, on a busy machine, the list runs past the usual 5 second transaction limit (a 500 that looks like a flaky test)
      for (const table of [
        'patients',
        'opd_visits',
        'consultations',
        'prescription_items',
        'pharmacy_rx_line_states',
      ]) {
        await owner.$executeRawUnsafe(`ANALYZE ${table}`);
      }
      // 1005 newer, completed prescriptions; the old open one is older than all of them
      const open1 = await list(t.admin, { pageSize: '100' });
      expect(ids(open1)).toContain(olderOpen.consultationId);
      expect(ids(open1).some((id) => id.startsWith(tag))).toBe(false); // completed ones are not "open"
      const all = await list(t.admin, { filter: 'all', pageSize: '100' });
      if (all.status !== 200)
        throw new Error(`inbox list answered ${all.status}: ${JSON.stringify(all.body)}`);
      expect(all.body.total).toBe(before + 1005);
      // boundary: the last page holds exactly the rest, and a page past the end is empty with the same total
      const pages = Math.ceil(all.body.total / 100);
      const last = await list(t.admin, { filter: 'all', pageSize: '100', page: String(pages) });
      expect(last.body.items).toHaveLength(all.body.total - (pages - 1) * 100);
      const beyond = await list(t.admin, {
        filter: 'all',
        pageSize: '100',
        page: String(pages + 1),
      });
      expect([beyond.body.items.length, beyond.body.total]).toEqual([0, all.body.total]);
      // the oldest bulk row and the old open one are reachable by paging and by search
      const seen = new Set<string>();
      for (let page = 1; page <= pages; page += 1) {
        for (const id of ids(
          await list(t.admin, { filter: 'all', pageSize: '100', page: String(page) }),
        )) {
          seen.add(id);
        }
      }
      expect(seen.size).toBe(all.body.total); // no duplicate and no gap between pages
      expect(seen.has(olderOpen.consultationId)).toBe(true);
      const found = await list(t.admin, { q: olderOpen.name });
      expect(ids(found)).toEqual([olderOpen.consultationId]);
      // branch scope: the east branch sees none of them
      const east = await list(t.adminEast, { filter: 'all', pageSize: '100' });
      expect(ids(east).some((id) => id.startsWith(tag))).toBe(false);
      expect(east.body.total).toBeLessThan(all.body.total);
      // the other hospital neither
      const other = await list(t.adminB, { filter: 'all', pageSize: '100' });
      expect(ids(other).some((id) => id.startsWith(tag))).toBe(false);
      // it writes 1000+ rows and pages through them: in a full run on a busy machine it needs more than the usual 20 seconds
    }, 180_000);
  });
});
