import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit } from '../../database/ipd-test-kit';
import { TECHNICIAN_PERMISSIONS, RADIOLOGIST_PERMISSIONS } from '../radiology-core/radiology-roles';
import { ROLE_TEMPLATES } from '../staff/staff.config';
import type { TokenService } from '../auth/token.service';
import { earlierWindow } from './ipd-earlier-results.service';

prepareTestEnv();
process.env.RADIOLOGY_RATE_LIMIT_UPLOAD_PER_MIN = '1000';

// the rows made through the API are stamped by the database, so the app's clock is the real one, held still
const NOW = new Date();
const ZONE = 'Asia/Kolkata';
const DAY = 86_400_000;

const template = (key: string) => [...ROLE_TEMPLATES.find((t) => t.key === key)!.permissions];

type Item = {
  id: string;
  name: string;
  group: string;
  result: string;
  fromIpNumber: string | null;
  doctorName: string | null;
  report: { at: string; replaced: boolean } | null;
};

describe('results from before this admission (hospigo_test)', () => {
  jest.setTimeout(240_000);

  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let tokens: TokenService;
  let kit: ReturnType<typeof createKit>;
  const ipd = ipdKit(
    () => app,
    owner,
    () => kit,
    () => clock.now(),
  );
  const { get, post, key, admit } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    tokens = booted.tokens;
    kit = createKit(owner, tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const read = (path: string, token: string) => http().get(path).set(as(token));
  const send = (path: string, token: string, body: object = {}) =>
    http().post(path).set(as(token)).send(body);
  const save = (path: string, token: string, body: object = {}) =>
    http().put(path).set(as(token)).send(body);

  async function hospital(label: string) {
    const c = await ipd.hospital(label);
    const radiology = await owner.module.findUniqueOrThrow({ where: { code: 'RADIOLOGY' } });
    await owner.hospitalModuleSubscription.create({
      data: { tenantId: c.h.tenant, moduleId: radiology.id },
    });
    await owner.branchModule.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        moduleId: radiology.id,
        enabledByIndigo: true,
      },
    });
    await owner.radiologyHospitalModality.create({
      data: { tenantId: c.h.tenant, modality: 'XRAY', changedBy: 'kit' },
    });
    const item = async (code: string, name: string, paise: number, scan = false) => {
      const row = await owner.chargeItem.create({
        data: {
          tenantId: c.h.tenant,
          code,
          name,
          kind: 'INVESTIGATION',
          ...(scan ? { category: 'RADIOLOGY' as const, modality: 'XRAY' } : {}),
        },
      });
      await owner.chargeItemPrice.create({
        data: {
          tenantId: c.h.tenant,
          chargeItemId: row.id,
          amountPaise: paise,
          effectiveFrom: new Date('2026-01-01'),
          createdBy: c.receptionId,
        },
      });
      return row.id;
    };
    const items = {
      cbc: await item('CBC', 'Complete blood count', 30_000),
      sugar: await item('SUG', 'Blood sugar fasting', 10_000),
      lipid: await item('LIP', 'Lipid profile', 60_000),
      free: await item('FRE', 'Camp blood group', 0),
      xray: await item('XR1', 'X-ray chest PA view', 40_000, true),
      knee: await item('XR2', 'X-ray knee', 50_000, true),
    };
    const person = (
      name: string,
      permissions: string[],
      branch = c.h.main,
      scope: 'BRANCH' | 'HOSPITAL' = 'BRANCH',
    ) => kit.person(c.h, name, [branch], { permissions, scope });
    const nurse = await person('wardnurse', template('NURSE'));
    const doctor = await person('orderdoc', template('DOCTOR'));
    const profile = await owner.doctorProfile.create({
      data: {
        tenantId: c.h.tenant,
        userId: doctor.id,
        code: 'DR201',
        printedName: 'Dr. Asha Nair',
      },
    });
    await owner.doctorFee.create({
      data: {
        tenantId: c.h.tenant,
        doctorProfileId: profile.id,
        visitType: 'NEW',
        amountPaise: 40_000,
        effectiveFrom: new Date('2026-01-01'),
        createdBy: c.receptionId,
      },
    });
    const tech = await person('xraytech', [...TECHNICIAN_PERMISSIONS]);
    const radiologist = await person('xraydoc', [...RADIOLOGIST_PERMISSIONS]);
    const counter = await person('frontdesk', template('RECEPTIONIST'));
    const nurseEast = await person('eastnurse', template('NURSE'), c.h.east);
    const branchAdmin = await person('onebranch', ['ipd.setup.write', 'ipd.admissions.read']);
    const noSheets = await person('nosheets', ['ipd.admissions.read']);
    const visiting = await person('outside', ['ipd.tally.sign']);
    return {
      ...c,
      items,
      wardNurse: nurse.token(c.h.main),
      orderDoctor: doctor.token(c.h.main),
      orderDoctorId: profile.id,
      tech: tech.token(c.h.main),
      radiologist: radiologist.token(c.h.main),
      counter: counter.token(c.h.main),
      nurseEast: nurseEast.token(c.h.east),
      branchAdmin: branchAdmin.token(c.h.main),
      noSheets: noSheets.token(c.h.main),
      visiting: visiting.token(c.h.main),
    };
  }
  type Cast = Awaited<ReturnType<typeof hospital>>;

  let c: Cast;
  let other: Cast;
  beforeAll(async () => {
    c = await hospital('ER');
    other = await hospital('ES');
    // the treating doctor also works at East, so the same patient can be admitted there
    await owner.userBranch.create({
      data: { tenantId: c.h.tenant, userId: c.doctorUserId, branchId: c.h.east },
    });
  });

  const admission = (patientId: string, daysAgo = 0, token = c.reception) =>
    post('admissions', token, {
      patientId,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Observation',
      mlc: false,
      insured: false,
      idempotencyKey: key(),
      admittedAt: new Date(NOW.getTime() - daysAgo * DAY).toISOString(),
    });
  /** A patient with no open admission: admitted and cancelled once, to make the patient. */
  const newPatient = async () => {
    const a = await admit(c, 0, null);
    await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    return a.patientId;
  };
  const discharge = (id: string) =>
    owner.ipdAdmission.update({ where: { id }, data: { status: 'DISCHARGED' } });

  /** An outpatient visit of this patient with these tests ordered: order ids by item. */
  async function opdOrders(patientId: string, items: string[]) {
    const made = await send('/opd/visits', c.counter, {
      patientId,
      doctorProfileId: c.orderDoctorId,
      visitType: 'NEW',
      idempotencyKey: key(),
    }).expect(201);
    await send(`/opd/visits/${made.body.id}/start`, c.orderDoctor).expect(200);
    await save(`/opd/visits/${made.body.id}/investigations`, c.orderDoctor, {
      chargeItemIds: items,
    }).expect(200);
    const orders = (await read(`/opd/visits/${made.body.id}/investigations`, c.counter).expect(200))
      .body.orders as Array<{ id: string; chargeItemId: string }>;
    await send(`/opd/visits/${made.body.id}/complete`, c.orderDoctor);
    return {
      visitId: made.body.id as string,
      orders: Object.fromEntries(orders.map((o) => [o.chargeItemId, o.id])),
    };
  }
  const bill = async (visitId: string, orderIds: string[], scans = false) => {
    await send(
      scans
        ? `/radiology/investigations/${visitId}/bills`
        : `/opd/visits/${visitId}/investigation-bills`,
      c.counter,
      { orderIds, confirmAdmitted: true, idempotencyKey: key() },
    ).expect(201);
    return owner.bill.findFirstOrThrow({
      where: { visitId, billType: 'INVESTIGATION' },
      orderBy: { createdAt: 'desc' },
    });
  };
  const refund = async (billId: string, amountPaise: number) => {
    const asked = await send(`/opd/bills/${billId}/refund-requests`, c.counter, {
      amountPaise,
      reason: 'Patient asks',
      idempotencyKey: key(),
    }).expect(201);
    await send(`/opd/refund-requests/${asked.body.request.id}/approve`, c.admin).expect(200);
  };
  const report = async (orderId: string, findings = 'No abnormality seen.') => {
    const study = await owner.radiologyStudy.findFirstOrThrow({ where: { orderId } });
    if (study.status === 'BILLED' || study.status === 'IN_PROGRESS') {
      await send(`/radiology/studies/${study.id}/complete`, c.tech, {}).expect(200);
    }
    const path = `/radiology/studies/${study.id}/report/typed`;
    const body = { findings, impression: 'Normal study.' };
    return study.status === 'REPORTED'
      ? save(path, c.radiologist, { ...body, reason: 'Corrected' }).expect(200)
      : send(path, c.radiologist, body).expect(201);
  };

  const list = async (id: string, token = c.wardNurse, query = '') =>
    (await get(`admissions/${id}/earlier-results${query}`, token).expect(200)).body as {
      days: number;
      cancelled: boolean;
      more: boolean;
      items: Item[];
    };
  const namesOf = async (id: string) => (await list(id)).items.map((i) => i.name).sort();
  const open = (admissionId: string, orderId: string, token = c.wardNurse) =>
    get(`admissions/${admissionId}/earlier-results/${orderId}/report`, token);

  /** One patient with one of everything, admitted now after an earlier admission. */
  let w: Awaited<ReturnType<typeof world>>;
  async function world() {
    const patientId = await newPatient();
    const opd = await opdOrders(patientId, [
      c.items.cbc,
      c.items.xray,
      c.items.sugar,
      c.items.free,
    ]);
    const scanOrder = opd.orders[c.items.xray]!;
    await bill(opd.visitId, [scanOrder], true);
    await report(scanOrder);
    // the sugar test stays ordered and unpaid
    await bill(opd.visitId, [opd.orders[c.items.cbc]!, opd.orders[c.items.free]!]);

    const before = (await admission(patientId, 3).expect(201)).body as {
      id: string;
      ipNumber: string;
    };
    await post(`admissions/${before.id}/orders`, c.wardNurse, {
      items: [c.items.lipid, c.items.knee],
      doctorId: c.orderDoctorId,
      note: 'Ward round',
      idempotencyKey: key(),
    }).expect(201);
    await discharge(before.id);
    const now = (await admission(patientId).expect(201)).body as { id: string; ipNumber: string };
    await post(`admissions/${now.id}/orders`, c.wardNurse, {
      items: [c.items.sugar],
      doctorId: c.orderDoctorId,
      note: 'Ward round',
      confirm: true,
      idempotencyKey: key(),
    }).expect(201);
    return { patientId, opd, scanOrder, before, now };
  }
  beforeAll(async () => {
    w = await world();
  });

  const EVERYTHING = [
    'Camp blood group',
    'Complete blood count',
    'Lipid profile',
    'X-ray chest PA view',
    'X-ray knee',
  ];

  it('lists what was paid or raised earlier, with what each one can show', async () => {
    const res = await list(w.now.id);
    expect(res).toMatchObject({ days: 30, cancelled: false, more: false });
    const by = Object.fromEntries(res.items.map((i) => [i.name, i]));
    expect(Object.keys(by).sort()).toEqual(EVERYTHING);
    expect(by['X-ray chest PA view']).toMatchObject({
      group: 'SCAN',
      result: 'REPORT',
      fromIpNumber: null,
      doctorName: 'Dr. Asha Nair',
      report: { replaced: false },
    });
    expect(by['Complete blood count']).toMatchObject({
      group: 'LAB',
      result: 'PAID_NO_RESULT',
      report: null,
    });
    expect(by['Camp blood group']!.result).toBe('PAID_NO_RESULT');
    expect(by['Lipid profile']).toMatchObject({
      result: 'ORDERED_NO_RESULT',
      fromIpNumber: w.before.ipNumber,
    });
    expect(by['X-ray knee']).toMatchObject({
      result: 'NOT_DONE_YET',
      fromIpNumber: w.before.ipNumber,
    });
    // the same for a doctor; no amounts or bill numbers for anyone, the Super Admin included
    expect((await list(w.now.id, c.orderDoctor)).items).toHaveLength(EVERYTHING.length);
    for (const token of [c.wardNurse, c.orderDoctor, c.admin]) {
      expect(JSON.stringify(await list(w.now.id, token))).not.toMatch(
        /paise|price|amount|total|refund|bill/i,
      );
    }
    // the earlier admission itself ends at its own admission day: nothing ordered since shows there
    expect(await namesOf(w.before.id)).toEqual([]);
  });

  it('only reads: no order, charge, bill or study is made or changed', async () => {
    const count = () =>
      Promise.all([
        owner.investigationOrder.count({ where: { tenantId: c.h.tenant } }),
        owner.ipdCharge.count({ where: { tenantId: c.h.tenant } }),
        owner.bill.count({ where: { tenantId: c.h.tenant } }),
        owner.radiologyStudy.count({ where: { tenantId: c.h.tenant } }),
      ]);
    const before = await count();
    await list(w.now.id);
    await open(w.now.id, w.scanOrder).expect(200);
    expect(await count()).toEqual(before);
  });

  it('opens the report for a nurse and a doctor, and writes the view log and the audit lines', async () => {
    const views = () => owner.radiologyReportView.count({ where: { tenantId: c.h.tenant } });
    const before = await views();
    const res = await open(w.now.id, w.scanOrder).expect(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['cache-control']).toBe('private, no-store');
    await open(w.now.id, w.scanOrder, c.orderDoctor).expect(200);
    expect(await views()).toBe(before + 2);
    // the opening writes the report's own line, as from the Orders tab; reading the list writes ours
    expect(
      await owner.auditLog.count({
        where: { tenantId: c.h.tenant, action: 'RADIOLOGY_REPORT_VIEW' },
      }),
    ).toBeGreaterThanOrEqual(2);
    const line = await owner.auditLog.findFirstOrThrow({
      where: { tenantId: c.h.tenant, action: 'IPD_EARLIER_RESULTS_VIEW' },
    });
    expect(line.entityLabel).toBe(w.now.ipNumber);
  });

  it('writes "opened an earlier report" with the IP number, beside the report\'s own line', async () => {
    const lines = (action: string) =>
      owner.auditLog.findMany({ where: { tenantId: c.h.tenant, action } });
    const reportViews = () => owner.radiologyReportView.count({ where: { tenantId: c.h.tenant } });
    const before = {
      admission: (await lines('IPD_EARLIER_REPORT_DOWNLOAD')).length,
      report: (await lines('RADIOLOGY_REPORT_VIEW')).length,
      views: await reportViews(),
    };
    await open(w.now.id, w.scanOrder).expect(200);
    const written = await lines('IPD_EARLIER_REPORT_DOWNLOAD');
    expect(written).toHaveLength(before.admission + 1);
    expect((await lines('RADIOLOGY_REPORT_VIEW')).length).toBe(before.report + 1);
    expect(await reportViews()).toBe(before.views + 1);
    const mine = written.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]!;
    expect(mine).toMatchObject({
      entityType: 'IPD_ADMISSION',
      entityId: w.now.id,
      entityLabel: w.now.ipNumber,
      actionType: 'DOWNLOAD',
      result: 'SUCCESS',
    });
    // the route and the method only: no patient name, no amount
    expect(Object.keys(mine.metadata as object).sort()).toEqual(['method', 'route']);
  });

  it('refuses the report of any row that is not listed', async () => {
    const stranger = await newPatient();
    const theirs = await opdOrders(stranger, [c.items.xray]);
    await bill(theirs.visitId, [theirs.orders[c.items.xray]!], true);
    await report(theirs.orders[c.items.xray]!);
    // another patient's scan, put into this patient's address
    await open(w.now.id, theirs.orders[c.items.xray]!).expect(404);
    // this patient's unpaid test, this admission's own order, a test with no report, nonsense
    await open(w.now.id, w.opd.orders[c.items.sugar]!).expect(404);
    const own = await owner.ipdOrder.findFirstOrThrow({ where: { admissionId: w.now.id } });
    await open(w.now.id, own.orderId).expect(404);
    await open(w.now.id, w.opd.orders[c.items.cbc]!).expect(404);
    await open(w.now.id, 'not-an-order-of-anybody').expect(404);
  });

  it('refuses everyone without the rights, another branch, another hospital and a switched-off module', async () => {
    const path = `admissions/${w.now.id}/earlier-results`;
    for (const token of [c.counter, c.noSheets, c.visiting, c.nobody, c.tech]) {
      await get(path, token).expect(403);
      await open(w.now.id, w.scanOrder, token).expect(403);
    }
    expect((await get(path, c.noSheets).expect(403)).body.reason).toBe('SHEETS_NEEDED');
    for (const token of [c.nurseEast, other.wardNurse, other.admin]) {
      await get(path, token).expect(404);
      await open(w.now.id, w.scanOrder, token).expect(404);
    }
    await http().get(`/ipd/${path}`).expect(401);
    const where = { tenantId: c.h.tenant, branchId: c.h.main, module: { code: 'IPD' } };
    await owner.branchModule.updateMany({ where, data: { enabledByIndigo: false } });
    await get(path, c.wardNurse).expect(403);
    await open(w.now.id, w.scanOrder).expect(403);
    await owner.branchModule.updateMany({ where, data: { enabledByIndigo: true } });
  });

  it('shows another branch nothing of this branch, even for the same patient', async () => {
    const patientId = await newPatient();
    const opd = await opdOrders(patientId, [c.items.xray]);
    await bill(opd.visitId, [opd.orders[c.items.xray]!], true);
    await report(opd.orders[c.items.xray]!);
    const east = (await admission(patientId, 0, c.receptionEast).expect(201)).body as {
      id: string;
    };
    expect((await list(east.id, c.nurseEast)).items).toEqual([]);
    await open(east.id, opd.orders[c.items.xray]!, c.nurseEast).expect(404);
  });

  it('leaves out moved, not taken, cancelled, not done and fully refunded tests; a part refund stays', async () => {
    const patientId = await newPatient();
    const opd = await opdOrders(patientId, [c.items.cbc, c.items.sugar, c.items.lipid]);
    const before = (await admission(patientId, 2).expect(201)).body as { id: string };
    await post(`admissions/${before.id}/orders/move`, c.wardNurse, {
      orderId: opd.orders[c.items.cbc],
      doctorId: c.orderDoctorId,
      note: 'Ward round',
      idempotencyKey: key(),
    }).expect(201);
    await post(`admissions/${before.id}/orders`, c.wardNurse, {
      items: [c.items.xray],
      doctorId: c.orderDoctorId,
      note: 'Ward round',
      idempotencyKey: key(),
    }).expect(201);
    const scan = await owner.ipdOrder.findFirstOrThrow({
      where: { admissionId: before.id, chargeItemId: c.items.xray },
    });
    await post(`orders/${scan.id}/cancellation`, c.admin, { reason: 'Error' }).expect(200);
    await owner.investigationOrder.update({
      where: { id: opd.orders[c.items.sugar]! },
      data: {
        status: 'NOT_TAKEN',
        notTakenReason: 'Went home',
        resolvedBy: c.receptionId,
        resolvedAt: clock.now(),
      },
    });
    await post(`admissions/${before.id}/orders`, c.wardNurse, {
      items: [c.items.knee],
      doctorId: c.orderDoctorId,
      note: 'Ward round',
      idempotencyKey: key(),
    }).expect(201);
    const knee = await owner.ipdOrder.findFirstOrThrow({
      where: { admissionId: before.id, chargeItemId: c.items.knee },
    });
    const study = await owner.radiologyStudy.findFirstOrThrow({
      where: { orderId: knee.orderId },
    });
    await send(`/ipd/scans/${study.id}/not-done`, c.tech, { reason: 'Machine down' }).expect(200);
    await discharge(before.id);
    const now = (await admission(patientId).expect(201)).body as { id: string };
    // the moved test shows once, as the earlier admission's
    expect((await list(now.id)).items.map((i) => i.name)).toEqual(['Complete blood count']);
    // a bill refunded in full drops off; one refunded in part stays, and a scan on it needs a new order
    const lab = await newPatient();
    const labs = await opdOrders(lab, [c.items.cbc]);
    const labBill = await bill(labs.visitId, [labs.orders[c.items.cbc]!]);
    const labStay = (await admission(lab).expect(201)).body as { id: string };
    expect(await namesOf(labStay.id)).toEqual(['Complete blood count']);
    await refund(labBill.id, labBill.totalPaise);
    expect(await namesOf(labStay.id)).toEqual([]);

    const part = await newPatient();
    const scans = await opdOrders(part, [c.items.xray, c.items.knee]);
    const scanBill = await bill(
      scans.visitId,
      [scans.orders[c.items.xray]!, scans.orders[c.items.knee]!],
      true,
    );
    const partStay = (await admission(part).expect(201)).body as { id: string };
    await refund(scanBill.id, 10_000);
    expect((await list(partStay.id)).items.map((i) => i.result)).toEqual([
      'NEW_ORDER_NEEDED',
      'NEW_ORDER_NEEDED',
    ]);
  });

  it('says a done scan with no report is not ready, and opens the newest version of a replaced one', async () => {
    const patientId = await newPatient();
    const opd = await opdOrders(patientId, [c.items.xray]);
    const orderId = opd.orders[c.items.xray]!;
    await bill(opd.visitId, [orderId], true);
    const stay = (await admission(patientId).expect(201)).body as { id: string };
    const study = await owner.radiologyStudy.findFirstOrThrow({ where: { orderId } });
    await send(`/radiology/studies/${study.id}/complete`, c.tech, {}).expect(200);
    expect((await list(stay.id)).items[0]).toMatchObject({ result: 'REPORT_NOT_READY' });
    await open(stay.id, orderId).expect(404);
    await report(orderId);
    await report(orderId, 'Second reading.');
    expect((await list(stay.id)).items[0]).toMatchObject({
      result: 'REPORT',
      report: { replaced: true },
    });
    const res = await open(stay.id, orderId).expect(200);
    expect(res.headers['content-disposition']).toContain('-v2.');
  });

  it('counts the window in whole days of the hospital', () => {
    // 1:30 in the morning of 11 March in India is still 10 March in UTC
    const window = earlierWindow(new Date('2026-03-10T20:00:00Z'), 30, ZONE);
    expect(window.since.toISOString()).toBe('2026-02-08T18:30:00.000Z');
    expect(window.end.toISOString()).toBe('2026-03-11T18:30:00.000Z');
  });

  it('follows the admission day, and keeps an old order that was done inside the window', async () => {
    const patientId = await newPatient();
    const before = (await admission(patientId, 3).expect(201)).body as { id: string };
    await post(`admissions/${before.id}/orders`, c.wardNurse, {
      items: [c.items.cbc],
      doctorId: c.orderDoctorId,
      note: 'Ward round',
      idempotencyKey: key(),
    }).expect(201);
    await discharge(before.id);
    const stay = (await admission(patientId).expect(201)).body as { id: string };
    // the order was made today: the admission day is moved around it
    const admittedOn = async (daysFromToday: number) => {
      await owner.ipdAdmission.update({
        where: { id: stay.id },
        data: { correctedAdmittedAt: new Date(NOW.getTime() + daysFromToday * DAY) },
      });
      return (await list(stay.id)).items.length;
    };
    expect(await admittedOn(-1)).toBe(0);
    expect(await admittedOn(0)).toBe(1);
    expect(await admittedOn(30)).toBe(1);
    expect(await admittedOn(31)).toBe(0);
    await owner.ipdOrder.updateMany({
      where: { admissionId: before.id },
      data: {
        status: 'DONE',
        doneBy: c.receptionId,
        doneAt: new Date(NOW.getTime() + 2 * DAY),
      },
    });
    expect((await list(stay.id)).items).toMatchObject([{ result: 'DONE_NO_RESULT' }]);
  });

  it('gives more rows a page at a time', async () => {
    // one more paid test than a page holds
    const many: string[] = [];
    for (let i = 0; i < 26; i += 1) {
      const item = await owner.chargeItem.create({
        data: { tenantId: c.h.tenant, code: `PG${i}`, name: `Panel ${i}`, kind: 'INVESTIGATION' },
      });
      await owner.chargeItemPrice.create({
        data: {
          tenantId: c.h.tenant,
          chargeItemId: item.id,
          amountPaise: 100,
          effectiveFrom: new Date('2026-01-01'),
          createdBy: c.receptionId,
        },
      });
      many.push(item.id);
    }
    const patientId = await newPatient();
    const opd = await opdOrders(patientId, many);
    await bill(
      opd.visitId,
      many.map((id) => opd.orders[id]!),
    );
    const stay = (await admission(patientId).expect(201)).body as { id: string };
    const first = await list(stay.id);
    expect([first.items.length, first.more]).toEqual([25, true]);
    const second = await list(stay.id, c.wardNurse, '?page=2');
    expect([second.items.length, second.more]).toEqual([26, false]);
    expect((await list(stay.id, c.wardNurse, '?page=abc')).items).toHaveLength(25);
  });

  it('shows nothing for a cancelled admission, and stays readable after discharge', async () => {
    const patientId = await newPatient();
    const opd = await opdOrders(patientId, [c.items.xray]);
    const orderId = opd.orders[c.items.xray]!;
    await bill(opd.visitId, [orderId], true);
    await report(orderId);
    const stay = (await admission(patientId).expect(201)).body as { id: string };
    await discharge(stay.id);
    expect((await list(stay.id)).items).toHaveLength(1);
    await open(stay.id, orderId).expect(200);
    await owner.ipdAdmission.update({ where: { id: stay.id }, data: { status: 'ADMITTED' } });
    await post(`admissions/${stay.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    expect(await list(stay.id)).toMatchObject({ cancelled: true, items: [] });
    await open(stay.id, orderId).expect(404);
  });

  it("the hospital's look-back days: default, limits, who may change it, the newest wins", async () => {
    const setup = async (token: string) =>
      (await get('setup', token).expect(200)).body.earlierResults;
    const put = (token: string, body: object) =>
      http().put('/ipd/settings/earlier-results').set(as(token)).send(body);
    expect(await setup(c.admin)).toEqual({ days: 30, minDays: 1, maxDays: 365, canEdit: true });
    expect(await setup(c.branchAdmin)).toMatchObject({ canEdit: false });
    const refused = await put(c.branchAdmin, { days: 60 }).expect(403);
    expect(refused.body.reason ?? refused.body.code).toContain('BRANCH_SCOPE');
    await put(c.wardNurse, { days: 60 }).expect(403);
    for (const bad of [{}, { days: 0 }, { days: 366 }, { days: 1.5 }, { days: '7' }]) {
      await put(c.admin, bad).expect(400);
    }
    await put(c.admin, { days: 7, tenantId: other.h.tenant }).expect(400);
    await put(c.admin, { days: 365 }).expect(200);
    clock.set(new Date(NOW.getTime() + 1000));
    await put(c.admin, { days: 1 }).expect(200);
    expect(await setup(c.admin)).toMatchObject({ days: 1 });
    expect((await list(w.now.id)).days).toBe(1);
    // another hospital keeps its own
    expect(await setup(other.admin)).toMatchObject({ days: 30 });
    // two saves at once: both answered, one value stands, and each left its line
    clock.set(new Date(NOW.getTime() + 2000));
    const both = await Promise.all([put(c.admin, { days: 10 }), put(c.admin, { days: 20 })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect([10, 20]).toContain((await setup(c.admin)).days);
    const lines = await owner.auditLog.count({
      where: { tenantId: c.h.tenant, action: 'IPD_EARLIER_RESULTS_DAYS_UPDATE' },
    });
    expect(lines).toBe(4);
    clock.set(NOW);
  });
});
