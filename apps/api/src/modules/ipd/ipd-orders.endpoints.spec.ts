import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import type { Client } from 'pg';
import { createOwnerPrisma, createPgClient } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit } from '../../database/ipd-test-kit';
import { TECHNICIAN_PERMISSIONS, RADIOLOGIST_PERMISSIONS } from '../radiology-core/radiology-roles';
import { ROLE_TEMPLATES } from '../staff/staff.config';
import type { TokenService } from '../auth/token.service';

prepareTestEnv();
process.env.RADIOLOGY_RATE_LIMIT_UPLOAD_PER_MIN = '1000';

// 24 Nov 2026, 10:00 in Asia/Kolkata
const NOW = new Date('2026-11-24T04:30:00Z');
const LAB = 30_000;
const XRAY = 40_000;

const template = (key: string) => [...ROLE_TEMPLATES.find((t) => t.key === key)!.permissions];

describe('inpatient orders (hospigo_test)', () => {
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
  const { get, post, key, admit, account } = ipd;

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

  /** An IPD hospital with Outpatient and Radiology, priced tests and scans, and the people who act. */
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
    const item = async (code: string, name: string, paise: number | null, scan = false) => {
      const row = await owner.chargeItem.create({
        data: {
          tenantId: c.h.tenant,
          code,
          name,
          kind: 'INVESTIGATION',
          ...(scan ? { category: 'RADIOLOGY' as const, modality: 'XRAY' } : {}),
        },
      });
      if (paise !== null) {
        await owner.chargeItemPrice.create({
          data: {
            tenantId: c.h.tenant,
            chargeItemId: row.id,
            amountPaise: paise,
            effectiveFrom: new Date('2026-01-01'),
            createdBy: c.receptionId,
          },
        });
      }
      return row.id;
    };
    const items = {
      cbc: await item('CBC', 'Complete blood count', LAB),
      sugar: await item('SUG', 'Blood sugar fasting', 10_000),
      lipid: await item('LIP', 'Lipid profile', 60_000),
      xray: await item('XR1', 'X-ray chest PA view', XRAY, true),
      knee: await item('XR2', 'X-ray knee', 50_000, true),
      free: await item('FRE', 'Camp blood group', 0),
      freeScan: await item('XR0', 'X-ray camp screening', 0, true),
      unpriced: await item('UNP', 'Serum ferritin', null),
    };
    const person = (name: string, permissions: string[], branch = c.h.main) =>
      kit.person(c.h, name, [branch], { permissions, scope: 'BRANCH' });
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
    return {
      ...c,
      items,
      wardNurse: nurse.token(c.h.main),
      wardNurseId: nurse.id,
      orderDoctor: doctor.token(c.h.main),
      orderDoctorId: profile.id,
      orderDoctorUserId: doctor.id,
      tech: tech.token(c.h.main),
      radiologist: radiologist.token(c.h.main),
      counter: counter.token(c.h.main),
      nurseEast: nurseEast.token(c.h.east),
    };
  }
  type Cast = Awaited<ReturnType<typeof hospital>>;

  let c: Cast;
  let other: Cast;
  beforeAll(async () => {
    c = await hospital('OA');
    other = await hospital('OB');
  });

  let bed = 0;
  /** A new admission waiting for a bed (no bed is used up). */
  const patient = () => admit(c, 0, null);

  const body = (items: string[], extra: object = {}) => ({
    items,
    doctorId: c.orderDoctorId,
    note: 'Written on the ward round',
    idempotencyKey: key(),
    ...extra,
  });
  const raise = (admissionId: string, items: string[], extra: object = {}, token = c.wardNurse) =>
    post(`admissions/${admissionId}/orders`, token, body(items, extra));
  const listed = async (admissionId: string, token = c.admin) =>
    (await get(`admissions/${admissionId}/orders`, token).expect(200)).body;
  const orderOf = async (admissionId: string, name: string) =>
    (await listed(admissionId)).orders.find((o: { name: string }) => o.name === name);
  const charges = async (admissionId: string) =>
    (await account(c, admissionId)).charges.filter(
      (x: { source: string }) => x.source === 'ORDER',
    ) as Array<{ id: string; amountPaise: number; kind: string; reversed: unknown }>;
  const live = async (admissionId: string) =>
    (await charges(admissionId)).filter((x) => !x.reversed).map((x) => x.amountPaise);
  const studyOf = async (admissionId: string, itemId: string) =>
    owner.radiologyStudy.findFirstOrThrow({
      where: {
        tenantId: c.h.tenant,
        chargeItemId: itemId,
        visit: { ipdOrders: { some: { admissionId } } },
      },
    });
  const report = async (studyId: string) => {
    await send(`/radiology/studies/${studyId}/complete`, c.tech, {}).expect(200);
    await send(`/radiology/studies/${studyId}/report/typed`, c.radiologist, {
      findings: 'No abnormality seen.',
      impression: 'Normal study.',
    }).expect(201);
  };

  // ------------------------------------------------------------------------------ raising

  it('a nurse orders a test and a scan: a finished visit, rows that are never billed, a work item and two charges', async () => {
    const a = await patient();
    const res = await raise(a.id, [c.items.cbc, c.items.xray], { emergency: true }).expect(201);
    expect(res.body.ids).toHaveLength(2);
    const orders = await owner.ipdOrder.findMany({
      where: { admissionId: a.id },
      include: { visit: true, order: { include: { radiologyStudy: true } } },
    });
    expect(orders).toHaveLength(2);
    for (const o of orders) {
      expect(o.visit).toMatchObject({
        visitType: 'SCAN_ORDER',
        status: 'COMPLETED',
        tokenNo: null,
        patientId: a.patientId,
        doctorProfileId: c.orderDoctorId,
      });
      expect(o.order.status).toBe('ON_ADMISSION');
    }
    const scan = orders.find((o) => o.chargeItemId === c.items.xray)!;
    expect(scan.order.radiologyStudy).toMatchObject({
      billId: null,
      billLineId: null,
      status: 'BILLED',
      emergency: true,
      patientId: a.patientId,
    });
    expect(orders.find((o) => o.chargeItemId === c.items.cbc)!.order.radiologyStudy).toBeNull();
    expect((await live(a.id)).sort()).toEqual([LAB, XRAY]);
    expect((await charges(a.id))[0]!.kind).toBe('INVESTIGATION');
    // the audit line counts and never names
    const line = await owner.auditLog.findFirstOrThrow({
      where: { tenantId: c.h.tenant, action: 'IPD_ORDER_CREATE', entityId: a.id },
    });
    expect(line.metadata).toEqual({ orders: 2 });
    expect(line.entityLabel).toBe(a.ipNumber);
  });

  it('shows amounts only with the charges right, and nothing to another branch or hospital', async () => {
    const a = await patient();
    await raise(a.id, [c.items.cbc]).expect(201);
    const forNurse = await listed(a.id, c.wardNurse);
    expect(forNurse.canRaise).toBe(true);
    expect(forNurse.orders[0]).toMatchObject({ name: 'Complete blood count', status: 'WAITING' });
    expect(JSON.stringify(forNurse)).not.toMatch(/paise/i);
    const items = (await get(`admissions/${a.id}/order-items`, c.wardNurse).expect(200)).body;
    expect(JSON.stringify(items)).not.toMatch(/paise/i);
    expect((await listed(a.id)).orders[0].pricePaise).toBe(LAB);
    await get(`admissions/${a.id}/orders`, c.nurseEast).expect(404);
    await get(`admissions/${a.id}/orders`, other.admin).expect(404);
    await get(`admissions/${a.id}/order-items`, other.wardNurse).expect(404);
  });

  it('a doctor orders for themselves with no note; anyone else must write it', async () => {
    const a = await patient();
    await raise(a.id, [c.items.cbc], { note: undefined }).expect(400);
    await raise(a.id, [c.items.cbc], { note: undefined }, c.orderDoctor).expect(201);
    // ordering in another doctor's name needs the note too
    await raise(a.id, [c.items.sugar], { note: '', doctorId: c.doctorId }, c.orderDoctor).expect(
      400,
    );
  });

  it('only who may order raises; a bad request writes nothing', async () => {
    const a = await patient();
    await raise(a.id, [c.items.cbc], {}, c.counter).expect(403);
    await raise(a.id, [c.items.cbc], {}, c.tech).expect(403);
    await raise(a.id, [c.items.cbc], {}, c.nurseEast).expect(404);
    await raise(a.id, [c.items.cbc], {}, other.wardNurse).expect(404);
    await raise(a.id, [other.items.cbc]).expect(400);
    await raise(a.id, [c.items.cbc], { doctorId: other.orderDoctorId }).expect(400);
    await raise(a.id, [c.items.cbc, c.items.cbc]).expect(400);
    await raise(a.id, []).expect(400);
    const unpriced = await raise(a.id, [c.items.cbc, c.items.unpriced]).expect(409);
    expect(unpriced.body.reason).toBe('NO_PRICE');
    expect(await owner.ipdOrder.count({ where: { admissionId: a.id } })).toBe(0);
    expect(await live(a.id)).toEqual([]);
  });

  it('a free test is ordered with no charge line', async () => {
    const a = await patient();
    await raise(a.id, [c.items.free]).expect(201);
    expect(await charges(a.id)).toEqual([]);
    expect((await orderOf(a.id, 'Camp blood group')).pricePaise).toBe(0);
    // it still has to be cancelled before the admission can be
    const refused = await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Error' }).expect(
      409,
    );
    expect(refused.body.reason).toBe('HAS_ORDERS');
  });

  it('the same press twice makes one order, also at the same moment', async () => {
    const a = await patient();
    const same = body([c.items.cbc, c.items.xray]);
    const [first, second] = await Promise.all([
      post(`admissions/${a.id}/orders`, c.wardNurse, same),
      post(`admissions/${a.id}/orders`, c.wardNurse, same),
    ]);
    expect([first.status, second.status]).toEqual([201, 201]);
    expect([...second.body.ids].sort()).toEqual([...first.body.ids].sort());
    expect(await live(a.id)).toHaveLength(2);
    const reused = await post(`admissions/${a.id}/orders`, c.wardNurse, {
      ...same,
      items: [c.items.sugar],
    }).expect(409);
    expect(reused.body.reason).toBe('REQUEST_KEY_REUSED');
  });

  it('asks before the same test a second time, also when two people order at once', async () => {
    const a = await patient();
    const [first, second] = await Promise.all([
      raise(a.id, [c.items.cbc]),
      raise(a.id, [c.items.cbc], {}, c.orderDoctor),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect([first.body.reason, second.body.reason]).toContain('ALREADY_ORDERED');
    const items = (await get(`admissions/${a.id}/order-items`, c.wardNurse).expect(200)).body.items;
    expect(items.find((i: { id: string }) => i.id === c.items.cbc).alreadyOrdered).toBe(true);
    await raise(a.id, [c.items.cbc], { confirm: true }).expect(201);
    expect(await live(a.id)).toEqual([LAB, LAB]);
  });

  it('refuses an admission that is over', async () => {
    const gone = await patient();
    await post(`admissions/${gone.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    expect((await raise(gone.id, [c.items.cbc]).expect(409)).body.reason).toBe(
      'ADMISSION_CANCELLED',
    );
    const left = await patient();
    await owner.ipdAdmission.update({ where: { id: left.id }, data: { status: 'DISCHARGED' } });
    expect((await raise(left.id, [c.items.cbc]).expect(409)).body.reason).toBe('ADMISSION_CLOSED');
  });

  // ------------------------------------------------------------------------------ one charge each

  /** An outpatient visit in consultation of this patient, with these tests ordered. */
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
      .body.orders as Array<{ id: string; chargeItemId: string; status: string }>;
    return {
      visitId: made.body.id as string,
      orders: Object.fromEntries(orders.map((o) => [o.chargeItemId, o.id])),
    };
  }
  const counterBill = (visitId: string, orderIds: string[], extra: object = {}) =>
    send(`/opd/visits/${visitId}/investigation-bills`, c.counter, {
      orderIds,
      idempotencyKey: key(),
      ...extra,
    });

  it('the counter asks before billing an admitted patient, and never bills an inpatient order', async () => {
    const before = await admit(c, 0, null);
    await post(`admissions/${before.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    const opd = await opdOrders(before.patientId, [c.items.cbc]);
    const again = await post('admissions', c.reception, {
      patientId: before.patientId,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Observation',
      mlc: false,
      insured: false,
      idempotencyKey: key(),
      admittedAt: NOW.toISOString(),
    }).expect(201);
    const pending = (await read('/opd/investigations/pending', c.counter).expect(200)).body.items;
    expect(pending.find((p: { visitId: string }) => p.visitId === opd.visitId).inpatient).toEqual({
      admissionId: again.body.id,
      ipNumber: again.body.ipNumber,
    });
    const refused = await counterBill(opd.visitId, [opd.orders[c.items.cbc]!]).expect(409);
    expect(refused.body).toMatchObject({
      code: 'PATIENT_ADMITTED',
      ipNumber: again.body.ipNumber,
    });
    await counterBill(opd.visitId, [opd.orders[c.items.cbc]!], { confirmAdmitted: true }).expect(
      201,
    );

    // paid at the counter since the admission: warned, then allowed
    const warned = await raise(again.body.id, [c.items.cbc]).expect(409);
    expect(warned.body.reason).toBe('PAID_AT_COUNTER');
    await raise(again.body.id, [c.items.cbc], { confirm: true }).expect(201);

    // the inpatient order is on no counter list and takes no bill
    const order = await owner.ipdOrder.findFirstOrThrow({ where: { admissionId: again.body.id } });
    const after = (await read('/opd/investigations/pending', c.counter).expect(200)).body.items;
    expect(after.map((p: { visitId: string }) => p.visitId)).not.toContain(order.visitId);
    await counterBill(order.visitId, [order.orderId], { confirmAdmitted: true }).expect(409);
  });

  it('an order and a counter bill at the same moment happen one after the other', async () => {
    const stay = await admit(c, 0, null);
    await post(`admissions/${stay.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    const opd = await opdOrders(stay.patientId, [c.items.xray]);
    const a = await post('admissions', c.reception, {
      patientId: stay.patientId,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Observation',
      mlc: false,
      insured: false,
      idempotencyKey: key(),
      admittedAt: NOW.toISOString(),
    }).expect(201);
    const [bill, order] = await Promise.all([
      send(`/radiology/investigations/${opd.visitId}/bills`, c.counter, {
        orderIds: [opd.orders[c.items.xray]!],
        confirmAdmitted: true,
        idempotencyKey: key(),
      }),
      raise(a.body.id, [c.items.xray]),
    ]);
    expect(bill.status).toBe(201);
    // whichever came first: the order is refused, as waiting at the counter or as already paid there
    expect(order.status).toBe(409);
    expect(['WAITING_AT_OPD', 'SCAN_PAID_AT_COUNTER']).toContain(order.body.reason);
    const second = await raise(a.body.id, [c.items.xray], { confirm: true }).expect(409);
    expect(second.body.reason).toBe('SCAN_PAID_AT_COUNTER');
  });

  it('a scan paid on a bill that is partly refunded is a reason to ask, never silently charged again', async () => {
    const before = await admit(c, 0, null);
    await post(`admissions/${before.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    const opd = await opdOrders(before.patientId, [c.items.xray, c.items.knee]);
    const a = await post('admissions', c.reception, {
      patientId: before.patientId,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Observation',
      mlc: false,
      insured: false,
      idempotencyKey: key(),
      admittedAt: NOW.toISOString(),
    }).expect(201);
    await send(`/radiology/investigations/${opd.visitId}/bills`, c.counter, {
      orderIds: [opd.orders[c.items.xray]!, opd.orders[c.items.knee]!],
      confirmAdmitted: true,
      idempotencyKey: key(),
    }).expect(201);
    const bill = await owner.bill.findFirstOrThrow({
      where: { visitId: opd.visitId, billType: 'INVESTIGATION' },
    });
    // only the knee's money goes back
    const asked = await send(`/opd/bills/${bill.id}/refund-requests`, c.counter, {
      amountPaise: 50_000,
      reason: 'Patient asks',
      idempotencyKey: key(),
    }).expect(201);
    await send(`/opd/refund-requests/${asked.body.request.id}/approve`, c.admin).expect(200);

    const refused = await raise(a.body.id, [c.items.xray]).expect(409);
    expect(refused.body.reason).toBe('SCAN_PART_REFUNDED');
    const listedItems = (
      await read(`/ipd/admissions/${a.body.id}/order-items`, c.admin).expect(200)
    ).body.items as Array<{ id: string; partRefundedScanBill: string | null }>;
    expect(listedItems.find((i) => i.id === c.items.xray)?.partRefundedScanBill).toBe(
      bill.billNumber,
    );
    await raise(a.body.id, [c.items.xray], { confirm: true }).expect(201);
  });

  it('a test waiting at the counter is a reason to ask, and an ordered one is not billed without a second yes', async () => {
    const before = await admit(c, 0, null);
    await post(`admissions/${before.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    const opd = await opdOrders(before.patientId, [c.items.cbc, c.items.sugar]);
    const a = await post('admissions', c.reception, {
      patientId: before.patientId,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Observation',
      mlc: false,
      insured: false,
      idempotencyKey: key(),
      admittedAt: NOW.toISOString(),
    }).expect(201);
    const items = (await get(`admissions/${a.body.id}/order-items`, c.wardNurse).expect(200)).body
      .items;
    expect(items.find((i: { id: string }) => i.id === c.items.cbc).waitingOpd).toBe(true);
    expect((await raise(a.body.id, [c.items.cbc]).expect(409)).body.reason).toBe('WAITING_AT_OPD');
    await raise(a.body.id, [c.items.cbc], { confirm: true }).expect(201);

    const pending = (await read('/opd/investigations/pending', c.counter).expect(200)).body.items;
    const rows = pending.find((p: { visitId: string }) => p.visitId === opd.visitId)
      .orders as Array<{
      chargeItemId: string;
      onAdmission?: boolean;
    }>;
    expect(rows.find((r) => r.chargeItemId === c.items.cbc)!.onAdmission).toBe(true);
    expect(rows.find((r) => r.chargeItemId === c.items.sugar)!.onAdmission).toBeUndefined();

    const orderIds = [opd.orders[c.items.cbc]!];
    const refused = await counterBill(opd.visitId, orderIds, { confirmAdmitted: true }).expect(409);
    expect(refused.body).toMatchObject({
      code: 'ORDERED_ON_ADMISSION',
      items: ['Complete blood count'],
    });
    // what is not on the admission bills as before; the other only with its own yes
    await counterBill(opd.visitId, [opd.orders[c.items.sugar]!], { confirmAdmitted: true }).expect(
      201,
    );
    await counterBill(opd.visitId, orderIds, {
      confirmAdmitted: true,
      confirmOrdered: true,
    }).expect(201);
  });

  it('a test marked done long after it was ordered still asks for a day from when it was done', async () => {
    const before = await admit(c, 0, null);
    await post(`admissions/${before.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    const opd = await opdOrders(before.patientId, [c.items.cbc]);
    const a = await post('admissions', c.reception, {
      patientId: before.patientId,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Observation',
      mlc: false,
      insured: false,
      idempotencyKey: key(),
      admittedAt: NOW.toISOString(),
    }).expect(201);
    await raise(a.body.id, [c.items.cbc], { confirm: true }).expect(201);
    const order = await orderOf(a.body.id, 'Complete blood count');
    const orderIds = [opd.orders[c.items.cbc]!];
    try {
      // the result comes two days later
      clock.set(new Date(NOW.getTime() + 48 * 3_600_000));
      await post(`orders/${order.id}/done`, c.wardNurse).expect(200);
      const pending = (await read('/opd/investigations/pending', c.counter).expect(200)).body.items;
      const [row] = pending.find((p: { visitId: string }) => p.visitId === opd.visitId).orders;
      expect(row.onAdmission).toBe(true);
      const refused = await counterBill(opd.visitId, orderIds, { confirmAdmitted: true }).expect(
        409,
      );
      expect(refused.body.code).toBe('ORDERED_ON_ADMISSION');
      // more than a day after it was done, it no longer asks
      clock.set(new Date(NOW.getTime() + 73 * 3_600_000));
      await counterBill(opd.visitId, orderIds, { confirmAdmitted: true }).expect(201);
    } finally {
      clock.set(NOW);
    }
  });

  it('the hospital says how long a lab test is remembered, at the counter and on the ward', async () => {
    const days = (counterTestLookbackDays: number) =>
      owner.opdSettings.update({
        where: { tenantId: c.h.tenant },
        data: { counterTestLookbackDays },
      });
    const later = (hours: number) => clock.set(new Date(NOW.getTime() + hours * 3_600_000));
    const admitFrom = async (patientId: string, hours: number) =>
      (
        await post('admissions', c.reception, {
          patientId,
          source: 'OPD',
          consultantId: c.doctorId,
          reason: 'Observation',
          mlc: false,
          insured: false,
          idempotencyKey: key(),
          admittedAt: new Date(NOW.getTime() + hours * 3_600_000).toISOString(),
        }).expect(201)
      ).body as { id: string };
    const fresh = async () => {
      const before = await admit(c, 0, null);
      await post(`admissions/${before.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
      return { patientId: before.patientId, opd: await opdOrders(before.patientId, [c.items.cbc]) };
    };
    try {
      // paid at the counter two days before the admission: forgotten after one day, warned within three.
      // The database dates a bill with its own clock, so the admission is placed from that moment.
      const paid = await fresh();
      await counterBill(paid.opd.visitId, [paid.opd.orders[c.items.cbc]!]).expect(201);
      const { createdAt } = await owner.bill.findFirstOrThrow({
        where: { visitId: paid.opd.visitId, billType: 'INVESTIGATION' },
      });
      const after = (createdAt.getTime() - NOW.getTime()) / 3_600_000 + 48;
      later(after);
      const a = await admitFrom(paid.patientId, after);
      await days(3);
      const warned = await raise(a.id, [c.items.cbc]).expect(409);
      expect(warned.body.reason).toBe('PAID_AT_COUNTER');
      await days(1);
      await raise(a.id, [c.items.cbc]).expect(201);

      // marked done on the ward two days ago: the counter still asks within three days, not after one
      later(0);
      const done = await fresh();
      const b = await admitFrom(done.patientId, 0);
      await raise(b.id, [c.items.cbc], { confirm: true }).expect(201);
      const order = await orderOf(b.id, 'Complete blood count');
      await post(`orders/${order.id}/done`, c.wardNurse).expect(200);
      later(48);
      const ids = [done.opd.orders[c.items.cbc]!];
      await days(3);
      const refused = await counterBill(done.opd.visitId, ids, { confirmAdmitted: true }).expect(
        409,
      );
      expect(refused.body.code).toBe('ORDERED_ON_ADMISSION');
      await days(1);
      await counterBill(done.opd.visitId, ids, { confirmAdmitted: true }).expect(201);
    } finally {
      clock.set(NOW);
      await days(1);
    }
    // the database holds the same limits
    await expect(days(0)).rejects.toThrow(/opd_settings_counter_test_lookback_chk/);
    await expect(days(31)).rejects.toThrow(/opd_settings_counter_test_lookback_chk/);
  });

  it('reception raises no scan order for an admitted patient of its branch', async () => {
    const a = await patient();
    const refused = await send('/radiology/orders/reception', c.counter, {
      patientId: a.patientId,
      chargeItemIds: [c.items.xray],
      emergency: false,
      idempotencyKey: key(),
    }).expect(409);
    expect(refused.body.reason).toBe('PATIENT_ADMITTED');
  });

  it('moves a waiting outpatient test to the admission and leaves the others billable', async () => {
    const before = await admit(c, 0, null);
    await post(`admissions/${before.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    const opd = await opdOrders(before.patientId, [c.items.cbc, c.items.sugar, c.items.lipid]);
    const a = await post('admissions', c.reception, {
      patientId: before.patientId,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Observation',
      mlc: false,
      insured: false,
      idempotencyKey: key(),
      admittedAt: NOW.toISOString(),
    }).expect(201);
    const view = await listed(a.body.id, c.wardNurse);
    expect(view.waitingOpd.map((w: { name: string }) => w.name).sort()).toEqual([
      'Blood sugar fasting',
      'Complete blood count',
      'Lipid profile',
    ]);
    const move = {
      orderId: opd.orders[c.items.cbc]!,
      doctorId: c.orderDoctorId,
      note: 'Carry on as ordered',
      idempotencyKey: key(),
    };
    const moved = await post(`admissions/${a.body.id}/orders/move`, c.wardNurse, move).expect(201);
    // the same press again
    const replay = await post(`admissions/${a.body.id}/orders/move`, c.wardNurse, move).expect(201);
    expect(replay.body.ids).toEqual(moved.body.ids);
    const old = await owner.investigationOrder.findUniqueOrThrow({ where: { id: move.orderId } });
    expect(old).toMatchObject({
      status: 'NOT_TAKEN',
      notTakenReason: `Moved to admission ${a.body.ipNumber}`,
    });
    expect(await live(a.body.id)).toEqual([LAB]);
    // once moved it cannot be moved again with a new key
    const twice = await post(`admissions/${a.body.id}/orders/move`, c.wardNurse, {
      ...move,
      confirm: true,
      idempotencyKey: key(),
    }).expect(409);
    expect(twice.body.reason).toBe('OPD_ORDER_NOT_WAITING');
    expect(await live(a.body.id)).toEqual([LAB]);
    // another patient's test is not found from this file
    const stranger = await patient();
    await post(`admissions/${stranger.id}/orders/move`, c.wardNurse, {
      ...move,
      orderId: opd.orders[c.items.sugar]!,
      idempotencyKey: key(),
    }).expect(404);
    await counterBill(opd.visitId, [opd.orders[c.items.sugar]!, opd.orders[c.items.lipid]!], {
      confirmAdmitted: true,
    }).expect(201);
  });

  it('keeps tests and scans out of the billing tally, and takes a written test as a reason to ask', async () => {
    const a = await patient();
    const list = (await get('procedures', c.nurse).expect(200)).body.items;
    expect(list).toEqual([]);
    await post(`admissions/${a.id}/tally`, c.nurse, {
      date: '2026-11-24',
      kind: 'PROCEDURE',
      doctorId: c.doctorId,
      quantity: 1,
      chargeItemId: c.items.cbc,
      idempotencyKey: key(),
    }).expect(400);
    // a line written before tests left the tally
    await owner.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER TABLE ipd_tally_entries DISABLE TRIGGER USER`);
      await tx.ipdTallyEntry.create({
        data: {
          tenantId: c.h.tenant,
          branchId: c.h.main,
          admissionId: a.id,
          tallyDate: new Date('2026-11-24'),
          kind: 'PROCEDURE',
          doctorProfileId: c.doctorId,
          quantity: 1,
          chargeItemId: c.items.cbc,
          idempotencyKey: key(),
          createdBy: c.nurseId,
          createdAt: NOW,
        },
      });
      await tx.$executeRawUnsafe(`ALTER TABLE ipd_tally_entries ENABLE TRIGGER USER`);
    });
    expect((await raise(a.id, [c.items.cbc]).expect(409)).body.reason).toBe('IN_TALLY');
    const old = await owner.ipdTallyEntry.findFirstOrThrow({ where: { admissionId: a.id } });
    await post(`tally/${old.id}/reverse`, c.nurse, {
      reason: 'Ordered instead',
      idempotencyKey: key(),
    }).expect(201);
    await raise(a.id, [c.items.cbc]).expect(201);
  });

  it('a signed tally line whose take back is not yet signed still asks', async () => {
    const a = await patient();
    // a signed line written before tests left the tally
    const line = await owner.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER TABLE ipd_tally_entries DISABLE TRIGGER USER`);
      await tx.$executeRawUnsafe(`ALTER TABLE ipd_tally_signatures DISABLE TRIGGER USER`);
      const entry = await tx.ipdTallyEntry.create({
        data: {
          tenantId: c.h.tenant,
          branchId: c.h.main,
          admissionId: a.id,
          tallyDate: new Date('2026-11-24'),
          kind: 'PROCEDURE',
          doctorProfileId: c.doctorId,
          quantity: 1,
          chargeItemId: c.items.cbc,
          idempotencyKey: key(),
          createdBy: c.nurseId,
          createdAt: NOW,
        },
      });
      await tx.ipdTallySignature.create({
        data: {
          tenantId: c.h.tenant,
          branchId: c.h.main,
          admissionId: a.id,
          tallyEntryId: entry.id,
          signedBy: c.nurseId,
          signedAt: NOW,
        },
      });
      await tx.$executeRawUnsafe(`ALTER TABLE ipd_tally_signatures ENABLE TRIGGER USER`);
      await tx.$executeRawUnsafe(`ALTER TABLE ipd_tally_entries ENABLE TRIGGER USER`);
      return entry;
    });
    await post(`tally/${line.id}/reverse`, c.nurse, {
      reason: 'Ordered instead',
      idempotencyKey: key(),
    }).expect(201);
    expect((await raise(a.id, [c.items.cbc]).expect(409)).body.reason).toBe('IN_TALLY');
  });

  it('keeps a test with a waiting inpatient order a lab test', async () => {
    const a = await patient();
    await raise(a.id, [c.items.sugar], { confirm: true }).expect(201);
    const refused = await post(`procedure-items/${c.items.sugar}/move`, c.admin).expect(409);
    expect(refused.body.reason).toBe('ORDERS_WAITING');
  });

  // ------------------------------------------------------------------------------ the scan

  it('is on the work list with the bed, is done without a bill, and its report opens from the file', async () => {
    const a = await admit(c, 0, bed++);
    await raise(a.id, [c.items.xray]).expect(201);
    const study = await studyOf(a.id, c.items.xray);
    const work = (await read('/radiology/studies?pageSize=50', c.tech).expect(200)).body.items;
    expect(work.find((s: { id: string }) => s.id === study.id).inpatient).toEqual({
      ipNumber: a.ipNumber,
      bed: { wardName: 'G1', bedNo: 1, bedsInWard: 1 },
    });
    await send(`/radiology/studies/${study.id}/start`, c.tech, { contrastUsed: false }).expect(200);
    expect((await orderOf(a.id, 'X-ray chest PA view')).status).toBe('IN_PROGRESS');
    await report(study.id);

    const order = await orderOf(a.id, 'X-ray chest PA view');
    expect(order).toMatchObject({ status: 'REPORT_READY', reportOpened: false });
    const dashboard = (await get('dashboard', c.admin).expect(200)).body;
    expect(dashboard.reportsUnread).toBeGreaterThan(0);
    // the ordering doctor's bell names the file, not an outpatient visit
    const notices = (await read('/radiology/notices', c.orderDoctor).expect(200)).body;
    expect(notices.admissions).toEqual([{ admissionId: a.id, ipNumber: a.ipNumber, reports: 1 }]);

    const path = `admissions/${a.id}/orders/${order.id}/report`;
    await get(path, c.counter).expect(403);
    await get(path, c.nurseEast).expect(404);
    await get(path, other.wardNurse).expect(404);
    const stranger = await patient();
    await get(`admissions/${stranger.id}/orders/${order.id}/report`, c.wardNurse).expect(404);
    // the same doctor with a role that lacks the inpatient codes: the report stays in the ordinary bell
    const holders = { tenantId: c.h.tenant, userId: c.orderDoctorUserId };
    const link = await owner.roleAssignment.findFirstOrThrow({ where: holders });
    const gone = await owner.rolePermission.findMany({
      where: {
        roleId: link.roleId,
        permission: { code: { in: ['ipd.admissions.read', 'ipd.sheets.read'] } },
      },
    });
    expect(gone).toHaveLength(2);
    await owner.rolePermission.deleteMany({
      where: { roleId: link.roleId, permissionId: { in: gone.map((g) => g.permissionId) } },
    });
    const without = (await read('/radiology/notices', c.orderDoctor).expect(200)).body;
    expect(without.admissions).toBeUndefined();
    expect(without.count).toBe(1);
    expect(without.ownFiles).toEqual([
      { reportId: expect.any(String), name: 'X-ray chest PA view', ipNumber: a.ipNumber },
    ]);
    await owner.rolePermission.createMany({ data: gone });

    const lines = (action: string) =>
      owner.auditLog.findMany({
        where: { tenantId: c.h.tenant, action },
        orderBy: { createdAt: 'desc' },
      });
    const opened = (await lines('IPD_ORDER_REPORT_DOWNLOAD')).filter((l) => l.result === 'SUCCESS');
    const reportLines = (await lines('RADIOLOGY_REPORT_VIEW')).length;
    const file = await get(path, c.wardNurse).expect(200);
    // "opened a report" with the IP number, beside the report's own line
    const written = (await lines('IPD_ORDER_REPORT_DOWNLOAD')).filter(
      (l) => l.result === 'SUCCESS',
    );
    expect(written).toHaveLength(opened.length + 1);
    expect(written[0]).toMatchObject({
      entityType: 'IPD_ADMISSION',
      entityId: a.id,
      entityLabel: a.ipNumber,
      actionType: 'DOWNLOAD',
    });
    expect(Object.keys(written[0]!.metadata as object).sort()).toEqual(['method', 'route']);
    expect((await lines('RADIOLOGY_REPORT_VIEW')).length).toBe(reportLines + 1);
    expect(file.headers['content-type']).toContain('application/pdf');
    expect((await orderOf(a.id, 'X-ray chest PA view')).reportOpened).toBe(true);
    // the doctor's own opening clears the bell
    await get(path, c.orderDoctor).expect(200);
    expect((await read('/radiology/notices', c.orderDoctor).expect(200)).body.count).toBe(0);

    // the totals count it apart, with its amount only for who may see inpatient charges
    const admin = await kit.person(c.h, `totals${bed}`, [c.h.main], {
      scope: 'BRANCH',
      permissions: ['radiology.reports.read'],
    });
    const totals = (await read('/radiology/reports/summary', admin.token(c.h.main)).expect(200))
      .body;
    expect(totals.inpatient.scans).toBeGreaterThan(0);
    expect(totals.inpatient.chargedPaise).toBeUndefined();
    expect(totals.totals.billedPaise).toBeLessThan(totals.inpatient.scans * XRAY + 1_000_000);
    const money = await kit.person(c.h, `money${bed}`, [c.h.main], {
      scope: 'BRANCH',
      permissions: ['radiology.reports.read', 'ipd.charges.read'],
    });
    const withMoney = (await read('/radiology/reports/summary', money.token(c.h.main)).expect(200))
      .body;
    expect(withMoney.inpatient.chargedPaise).toBeGreaterThanOrEqual(XRAY);

    // a finished scan cannot be cancelled or marked not done
    expect(
      (await post(`orders/${order.id}/cancellation`, c.admin, { reason: 'Late' }).expect(409)).body
        .reason,
    ).toBe('SCAN_DONE');
    expect(
      (await post(`scans/${study.id}/not-done`, c.tech, { reason: 'Late' }).expect(409)).body
        .reason,
    ).toBe('SCAN_DONE');
    expect(await live(a.id)).toEqual([XRAY]);
    // the patient's Visits tab labels it
    const visits = (await read(`/patients/${a.patientId}/visits`, c.counter).expect(200)).body;
    expect(visits.items[0].inpatientIpNumber).toBe(a.ipNumber);
  });

  it('only who may order marks a test done or moves one to the admission', async () => {
    const before = await admit(c, 0, null);
    await post(`admissions/${before.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    const opd = await opdOrders(before.patientId, [c.items.sugar]);
    const a = await post('admissions', c.reception, {
      patientId: before.patientId,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Observation',
      mlc: false,
      insured: false,
      idempotencyKey: key(),
      admittedAt: NOW.toISOString(),
    }).expect(201);
    await raise(a.body.id, [c.items.cbc]).expect(201);
    const lab = await orderOf(a.body.id, 'Complete blood count');
    const move = {
      orderId: opd.orders[c.items.sugar]!,
      doctorId: c.orderDoctorId,
      note: 'Carry on as ordered',
      idempotencyKey: key(),
    };
    for (const token of [c.counter, c.tech]) {
      await post(`orders/${lab.id}/done`, token).expect(403);
      await post(`admissions/${a.body.id}/orders/move`, token, move).expect(403);
    }
    expect((await orderOf(a.body.id, 'Complete blood count')).status).toBe('WAITING');
    const old = await owner.investigationOrder.findUniqueOrThrow({ where: { id: move.orderId } });
    expect(old.status).toBe('ORDERED');
    expect(await live(a.body.id)).toEqual([LAB]);
  });

  // ------------------------------------------------------------------------------ cancel, not done

  it('cancels a waiting order by reception or an Admin, and a test marked done only by an Admin', async () => {
    const a = await patient();
    await raise(a.id, [c.items.xray, c.items.cbc], { confirm: true }).expect(201);
    const scan = await orderOf(a.id, 'X-ray chest PA view');
    const lab = await orderOf(a.id, 'Complete blood count');
    const may = async (token: string) =>
      Object.fromEntries(
        (await listed(a.id, token)).orders.map(
          (o: { id: string; canCancel: boolean; canAskCancel: boolean }) => [
            o.id,
            [o.canCancel, o.canAskCancel],
          ],
        ),
      );
    for (const token of [c.wardNurse, c.orderDoctor]) {
      expect(await may(token)).toEqual({ [scan.id]: [false, true], [lab.id]: [false, true] });
    }
    for (const token of [c.counter, c.admin]) {
      expect((await may(token))[scan.id][0]).toBe(true);
      expect((await may(token))[lab.id][0]).toBe(true);
    }
    // a nurse or doctor is refused outright, for a scan and for a test
    for (const token of [c.wardNurse, c.orderDoctor, c.tech]) {
      await post(`orders/${scan.id}/cancellation`, token, { reason: 'No' }).expect(403);
      await post(`orders/${lab.id}/cancellation`, token, { reason: 'No' }).expect(403);
    }
    await post(`orders/${scan.id}/cancellation`, c.counter, {}).expect(400);
    await post(`orders/${scan.id}/cancellation`, other.counter, { reason: 'No' }).expect(404);

    await post(`orders/${scan.id}/cancellation`, c.counter, { reason: 'Not needed' }).expect(200);
    await post(`orders/${scan.id}/cancellation`, c.counter, { reason: 'Not needed' }).expect(200);
    await post(`orders/${scan.id}/cancellation`, c.admin, { reason: 'Again' }).expect(409);
    const study = await studyOf(a.id, c.items.xray);
    expect(study.status).toBe('NOT_DONE');
    // a scan that will not be done is on no list of the patient's scans
    const theirs = (await read(`/radiology/patients/${a.patientId}/reports`, c.admin).expect(200))
      .body;
    expect(theirs.items.map((i: { id: string }) => i.id)).not.toContain(study.id);
    await send(`/radiology/studies/${study.id}/start`, c.tech, { contrastUsed: false }).expect(409);
    await send(`/radiology/studies/${study.id}/complete`, c.tech, {}).expect(409);
    expect(await live(a.id)).toEqual([LAB]);

    // done, then cancelled by an Admin
    await post(`orders/${lab.id}/done`, c.wardNurse).expect(200);
    await post(`orders/${lab.id}/done`, c.wardNurse).expect(200);
    expect((await orderOf(a.id, 'Complete blood count')).status).toBe('DONE');
    // reception cancels only what still waits
    const done = await post(`orders/${lab.id}/cancellation`, c.counter, {
      reason: 'Sample lost',
    }).expect(403);
    expect(done.body.reason).toBe('CANCEL_NEEDS_ADMIN');
    await post(`orders/${lab.id}/cancellation`, c.admin, { reason: 'Sample lost' }).expect(200);
    expect(await live(a.id)).toEqual([]);
    const all = await listed(a.id);
    expect(all.orders.map((o: { status: string }) => o.status)).toEqual(['CANCELLED', 'CANCELLED']);
    expect(all.orders[0].cancelled.reason).toBeTruthy();
    // with every order cancelled the admission can be
    await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Admitted in error' }).expect(200);
  });

  it('a scan is not marked done by a tap, and an order charge is not taken back by hand', async () => {
    const a = await patient();
    await raise(a.id, [c.items.xray], { confirm: true }).expect(201);
    const scan = await orderOf(a.id, 'X-ray chest PA view');
    expect((await post(`orders/${scan.id}/done`, c.wardNurse).expect(409)).body.reason).toBe(
      'DONE_ON_WORK_LIST',
    );
    const [charge] = await charges(a.id);
    const refused = await post(`charges/${charge!.id}/reverse`, c.admin, {
      reason: 'By hand',
      idempotencyKey: key(),
    }).expect(409);
    expect(refused.body.reason).toBe('ORDER_CHARGE');
  });

  it('a cancel and a start at the same moment cannot both win', async () => {
    for (let round = 0; round < 3; round += 1) {
      const a = await patient();
      await raise(a.id, [c.items.xray], { confirm: true }).expect(201);
      const scan = await orderOf(a.id, 'X-ray chest PA view');
      const study = await studyOf(a.id, c.items.xray);
      const [cancelled, started] = await Promise.all([
        post(`orders/${scan.id}/cancellation`, c.counter, { reason: 'Not needed' }),
        send(`/radiology/studies/${study.id}/start`, c.tech, { contrastUsed: false }),
      ]);
      expect([cancelled.status, started.status].sort()).toEqual([200, 409]);
      const now = await studyOf(a.id, c.items.xray);
      if (cancelled.status === 200) {
        expect(now.status).toBe('NOT_DONE');
        expect(await live(a.id)).toEqual([]);
      } else {
        expect(cancelled.body.reason).toBe('SCAN_STARTED');
        expect(now.status).toBe('IN_PROGRESS');
        expect(await live(a.id)).toEqual([XRAY]);
      }
    }
  });

  it('refuses a cancel that would leave discounts above charges, but never a not done', async () => {
    const a = await patient();
    await raise(a.id, [c.items.knee]).expect(201);
    await post(`admissions/${a.id}/discounts`, c.admin, {
      amountPaise: 50_000,
      reason: 'Concession',
      idempotencyKey: key(),
    }).expect(201);
    const order = await orderOf(a.id, 'X-ray knee');
    const refused = await post(`orders/${order.id}/cancellation`, c.admin, {
      reason: 'Not needed',
    }).expect(409);
    expect(refused.body.reason).toBe('DISCOUNT_ABOVE_CHARGES');
    expect((await studyOf(a.id, c.items.knee)).status).toBe('BILLED');

    const study = await studyOf(a.id, c.items.knee);
    await post(`scans/${study.id}/not-done`, c.wardNurse, { reason: 'No' }).expect(403);
    await post(`scans/${study.id}/not-done`, other.tech, { reason: 'No' }).expect(404);
    await send(`/radiology/studies/${study.id}/start`, c.tech, { contrastUsed: false }).expect(200);
    expect(
      (await post(`orders/${order.id}/cancellation`, c.admin, { reason: 'Not needed' }).expect(409))
        .body.reason,
    ).toBe('SCAN_STARTED');
    await post(`scans/${study.id}/not-done`, c.tech, { reason: 'Could not lie still' }).expect(200);
    await post(`scans/${study.id}/not-done`, c.tech, { reason: 'Could not lie still' }).expect(200);
    expect(await live(a.id)).toEqual([]);
    expect((await orderOf(a.id, 'X-ray knee')).status).toBe('NOT_DONE');
    expect((await account(c, a.id)).discountAboveCharges).toBe(true);
    // an order is never blocked by money (an emergency scan)
    await raise(a.id, [c.items.knee]).expect(201);
    const dashboard = (await get('dashboard', c.wardNurse)).body;
    expect(dashboard).not.toHaveProperty('money');
    const admin = (await get('dashboard', c.admin).expect(200)).body;
    expect(admin.scansNotDone).toBeGreaterThan(0);
    expect(admin.ordersPending).toBeGreaterThan(0);
    expect((await get(`admissions/${a.id}`, c.admin).expect(200)).body.pendingOrders).toBe(1);
    // a study of a counter bill is not found by "not done"
    const counterStudy = await owner.radiologyStudy.findFirst({
      where: { tenantId: c.h.tenant, billId: { not: null } },
    });
    if (counterStudy) {
      await post(`scans/${counterStudy.id}/not-done`, c.tech, { reason: 'No' }).expect(404);
    }
  });

  it('gives reception no order figures, and another branch no order to act on', async () => {
    const a = await patient();
    await raise(a.id, [c.items.xray, c.items.lipid], { confirm: true }).expect(201);
    const lab = await orderOf(a.id, 'Lipid profile');
    const scan = await orderOf(a.id, 'X-ray chest PA view');
    const study = await studyOf(a.id, c.items.xray);
    expect((await get('dashboard', c.admin).expect(200)).body.ordersPending).toBeGreaterThan(0);
    const desk = (await get('dashboard', c.counter).expect(200)).body;
    for (const figure of ['ordersPending', 'reportsUnread', 'scansNotDone']) {
      expect(desk).not.toHaveProperty(figure);
      expect(desk).not.toHaveProperty(`${figure}Files`);
    }
    const eastDesk = await kit.person(c.h, 'eastdesk', [c.h.east], {
      scope: 'BRANCH',
      permissions: template('RECEPTIONIST'),
    });
    await post(`orders/${scan.id}/cancellation`, eastDesk.token(c.h.east), { reason: 'No' }).expect(
      404,
    );
    await post(`orders/${lab.id}/done`, c.nurseEast).expect(404);
    const radiology = await owner.module.findUniqueOrThrow({ where: { code: 'RADIOLOGY' } });
    await owner.branchModule.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.east,
        moduleId: radiology.id,
        enabledByIndigo: true,
      },
    });
    const east = await kit.person(c.h, 'easttech', [c.h.east], {
      scope: 'BRANCH',
      permissions: [...TECHNICIAN_PERMISSIONS],
    });
    await post(`scans/${study.id}/not-done`, east.token(c.h.east), { reason: 'No' }).expect(404);
    expect((await studyOf(a.id, c.items.xray)).status).toBe('BILLED');
    expect(await live(a.id)).toHaveLength(2);
  });

  it('with Radiology off at the branch a scan behaves like a lab test', async () => {
    const d = await hospital('OC');
    await owner.branchModule.updateMany({
      where: { tenantId: d.h.tenant, module: { code: 'RADIOLOGY' } },
      data: { enabledByIndigo: false },
    });
    const a = await admit(d, 0, null);
    await post(`admissions/${a.id}/orders`, d.wardNurse, {
      items: [d.items.xray],
      doctorId: d.orderDoctorId,
      note: 'Film outside',
      idempotencyKey: key(),
    }).expect(201);
    expect(await owner.radiologyStudy.count({ where: { tenantId: d.h.tenant } })).toBe(0);
    const [order] = (await get(`admissions/${a.id}/orders`, d.wardNurse).expect(200)).body.orders;
    expect(order).toMatchObject({ group: 'SCAN', canMarkDone: true, canCancel: false });
    await post(`orders/${order.id}/done`, d.wardNurse).expect(200);
  });

  it('is closed when the Inpatient module is off', async () => {
    const d = await hospital('OD');
    const a = await admit(d, 0, null);
    await owner.branchModule.updateMany({
      where: { tenantId: d.h.tenant, module: { code: 'IPD' } },
      data: { enabledByIndigo: false },
    });
    await get(`admissions/${a.id}/orders`, d.admin).expect(403);
    await post(`admissions/${a.id}/orders`, d.wardNurse, {
      items: [d.items.cbc],
      doctorId: d.orderDoctorId,
      note: 'x',
      idempotencyKey: key(),
    }).expect(403);
  });

  // ------------------------------------------------------------------------------ asking to cancel

  describe('asking to cancel an order', () => {
    let appDb: Client;
    beforeAll(async () => {
      appDb = createPgClient('app');
      await appDb.connect();
    });
    afterAll(async () => {
      await appDb.end();
    });

    const ask = (orderId: string, token = c.wardNurse, extra: object = {}) =>
      post(`orders/${orderId}/cancellation-requests`, token, {
        reason: 'Ordered by mistake',
        idempotencyKey: key(),
        ...extra,
      });
    const approve = (id: string, token = c.admin, body: object = {}) =>
      post(`cancellation-requests/${id}/approve`, token, body);
    const reject = (id: string, token = c.admin) =>
      post(`cancellation-requests/${id}/reject`, token, { note: 'It is needed' });
    const requests = (orderId: string) =>
      owner.ipdCancelRequest.findMany({
        where: { ipdOrderId: orderId },
        orderBy: { requestedAt: 'asc' },
      });
    const count = async (token = c.admin) =>
      (await get('waiting/cancellations', token).expect(200)).body.count as number;
    const person = (name: string, permissions: string[]) =>
      kit.person(c.h, name, [c.h.main], { scope: 'BRANCH', permissions });

    /** A new admission with one order of each item. */
    async function ordered(...names: Array<keyof Cast['items']>) {
      const a = await patient();
      await raise(
        a.id,
        names.map((n) => c.items[n]),
        { confirm: true },
      ).expect(201);
      const rows = await owner.ipdOrder.findMany({ where: { admissionId: a.id } });
      return {
        a,
        ids: names.map((n) => rows.find((r) => r.chargeItemId === c.items[n])!.id),
      };
    }

    /** One application-login transaction of this hospital. */
    async function appTx(sql: string, values: unknown[]) {
      await appDb.query('BEGIN');
      try {
        await appDb.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
        await appDb.query(sql, values);
        await appDb.query('COMMIT');
      } catch (error) {
        await appDb.query('ROLLBACK');
        throw error;
      }
    }

    it('takes a request from a nurse or doctor, once, and approving cancels with one reversal', async () => {
      const before = await count();
      const { a, ids } = await ordered('cbc', 'xray');
      const [lab, scan] = ids as [string, string];
      await ask(scan, c.counter).expect(403);
      await ask(scan, c.tech).expect(403);
      await ask(scan, c.nurseEast).expect(404);
      await ask(scan, other.wardNurse).expect(404);
      await ask(scan, c.wardNurse, { reason: ' ' }).expect(400);

      const press = { reason: 'Ordered by mistake', idempotencyKey: key() };
      const made = await ask(scan, c.wardNurse, press).expect(201);
      expect((await ask(scan, c.wardNurse, press).expect(201)).body.id).toBe(made.body.id);
      expect((await ask(scan, c.orderDoctor).expect(409)).body.reason).toBe(
        'CANCELLATION_ALREADY_ASKED',
      );
      expect((await ask(lab, c.wardNurse, press).expect(409)).body.reason).toBe(
        'REQUEST_KEY_REUSED',
      );
      // nothing changed yet, and nothing is blocked
      expect((await live(a.id)).sort()).toEqual([LAB, XRAY]);
      expect(await count()).toBe(before + 1);
      const seen = (await listed(a.id, c.wardNurse)).orders.find(
        (o: { id: string }) => o.id === scan,
      );
      expect(seen).toMatchObject({
        canAskCancel: false,
        cancelRequest: { status: 'REQUESTED', reason: 'Ordered by mistake' },
      });
      const shown = (await get('cancellation-requests', c.admin).expect(200)).body.waiting.find(
        (r: { id: string }) => r.id === made.body.id,
      );
      expect(shown).toMatchObject({
        orderName: 'X-ray chest PA view',
        orderPricePaise: XRAY,
        bed: null,
        mine: false,
      });
      // the admission's own list of requests does not take it over
      const file = (await get(`admissions/${a.id}`, c.admin).expect(200)).body;
      expect(file.cancelRequests).toEqual([]);

      await approve(made.body.id, c.wardNurse).expect(403);
      await approve(made.body.id, other.admin).expect(404);
      await approve(made.body.id).expect(200);
      await approve(made.body.id).expect(200);
      expect(await live(a.id)).toEqual([LAB]);
      const reversals = await owner.ipdCharge.count({
        where: { ipdOrderId: scan, entryType: 'REVERSAL' },
      });
      expect(reversals).toBe(1);
      expect((await studyOf(a.id, c.items.xray)).status).toBe('NOT_DONE');
      const row = await owner.ipdOrder.findUniqueOrThrow({ where: { id: scan } });
      expect(row).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'Ordered by mistake',
        cancelledBy: c.adminId,
      });
      expect((await requests(scan))[0]).toMatchObject({
        status: 'APPROVED',
        decidedBy: c.adminId,
      });
      expect(await count()).toBe(before);
      // the log names the act and the IP number, never the test
      const lines = await owner.auditLog.findMany({
        where: {
          tenantId: c.h.tenant,
          entityId: a.id,
          action: { startsWith: 'IPD_ORDER_CANCELLATION' },
        },
      });
      expect(lines.map((l) => l.action).sort()).toEqual([
        'IPD_ORDER_CANCELLATION',
        'IPD_ORDER_CANCELLATION_APPROVE',
        'IPD_ORDER_CANCELLATION_REQUEST_CREATE',
      ]);
      expect(lines.every((l) => l.entityLabel === a.ipNumber)).toBe(true);
    });

    it('declines with a note, never by who asked, and may be asked again', async () => {
      const { a, ids } = await ordered('cbc');
      const [lab] = ids as [string];
      // holds both the right to order and the Admin's right: may ask, never decide their own
      const both = await person('headnurse', [
        'ipd.admissions.read',
        'ipd.orders.raise',
        'ipd.discounts.approve',
      ]);
      const mine = await ask(lab, both.token(c.h.main)).expect(201);
      for (const answer of [approve, reject]) {
        const own = await answer(mine.body.id, both.token(c.h.main)).expect(409);
        expect(own.body.reason).toBe('OWN_REQUEST');
      }
      await post(`cancellation-requests/${mine.body.id}/reject`, c.admin, {}).expect(400);
      await reject(mine.body.id).expect(200);
      expect(await live(a.id)).toEqual([LAB]);
      expect((await approve(mine.body.id).expect(409)).body.reason).toBe('ALREADY_DECIDED');
      const seen = (await listed(a.id, c.wardNurse)).orders[0];
      expect(seen).toMatchObject({
        canAskCancel: true,
        cancelRequest: { status: 'DECLINED', note: 'It is needed' },
      });
      await ask(lab).expect(201);
    });

    it('gives each right only its own kind of request', async () => {
      const { ids } = await ordered('cbc');
      const order = (await ask(ids[0]!).expect(201)).body.id as string;
      const stay = await patient();
      const admission = (
        await post(`admissions/${stay.id}/cancellation-requests`, c.reception, {
          reason: 'Wrong patient',
          idempotencyKey: key(),
        }).expect(201)
      ).body.id as string;
      const setup = (await person('setuponly', ['ipd.setup.write'])).token(c.h.main);
      const money = (await person('discountonly', ['ipd.discounts.approve'])).token(c.h.main);
      const waiting = async (token: string) =>
        (await get('cancellation-requests', token).expect(200)).body.waiting.map(
          (r: { id: string }) => r.id,
        ) as string[];
      expect(await waiting(setup)).toContain(admission);
      expect(await waiting(setup)).not.toContain(order);
      expect(await waiting(money)).toContain(order);
      expect(await waiting(money)).not.toContain(admission);
      expect((await count(setup)) + (await count(money))).toBe(await count());
      await approve(order, setup).expect(403);
      await reject(order, setup).expect(403);
      await approve(admission, money).expect(403);
      await reject(admission, money).expect(403);
      await reject(order, money).expect(200);
      await reject(admission, setup).expect(200);
    });

    it('runs the checks of a direct cancel at asking and at approval, and waits when refused', async () => {
      const { a, ids } = await ordered('knee');
      const [knee] = ids as [string];
      const made = (await ask(knee).expect(201)).body.id as string;
      await post(`admissions/${a.id}/discounts`, c.admin, {
        amountPaise: 50_000,
        reason: 'Concession',
        idempotencyKey: key(),
      }).expect(201);
      expect((await approve(made).expect(409)).body.reason).toBe('DISCOUNT_ABOVE_CHARGES');
      expect((await requests(knee))[0]!.status).toBe('REQUESTED');
      expect((await studyOf(a.id, c.items.knee)).status).toBe('BILLED');
      await reject(made).expect(200);
      expect((await ask(knee).expect(409)).body.reason).toBe('DISCOUNT_ABOVE_CHARGES');
    });

    it('cannot cancel a started scan, and closes the request when the scan is done', async () => {
      const { a, ids } = await ordered('xray');
      const [scan] = ids as [string];
      const made = (await ask(scan).expect(201)).body.id as string;
      const study = await studyOf(a.id, c.items.xray);
      await send(`/radiology/studies/${study.id}/start`, c.tech, { contrastUsed: false }).expect(
        200,
      );
      for (const token of [c.counter, c.admin]) {
        const refused = await post(`orders/${scan}/cancellation`, token, { reason: 'No' });
        expect(refused.body.reason).toBe('SCAN_STARTED');
      }
      expect((await approve(made).expect(409)).body.reason).toBe('SCAN_STARTED');
      expect((await requests(scan))[0]!.status).toBe('REQUESTED');

      await send(`/radiology/studies/${study.id}/complete`, c.tech, {}).expect(200);
      expect((await requests(scan))[0]!.status).toBe('CLOSED');
      expect((await approve(made).expect(409)).body.reason).toBe('ALREADY_DECIDED');
      // a scan already done is cancelled by nobody, and takes no request
      for (const token of [c.counter, c.admin]) {
        const refused = await post(`orders/${scan}/cancellation`, token, { reason: 'No' });
        expect(refused.body.reason).toBe('SCAN_DONE');
      }
      expect((await ask(scan).expect(409)).body.reason).toBe('SCAN_DONE');
      expect(await live(a.id)).toEqual([XRAY]);
      const seen = (await listed(a.id, c.counter)).orders[0];
      expect(seen).toMatchObject({ canCancel: false, doneScanNoCancel: true });
    });

    it('closes the request when the order is cancelled, marked done or marked not done', async () => {
      const { a, ids } = await ordered('cbc', 'sugar', 'knee');
      const [cbc, sugar, knee] = ids as [string, string, string];
      const made = [];
      for (const id of ids) made.push((await ask(id).expect(201)).body.id as string);
      await post(`orders/${cbc}/cancellation`, c.counter, { reason: 'Not needed' }).expect(200);
      await post(`orders/${sugar}/done`, c.wardNurse).expect(200);
      const study = await studyOf(a.id, c.items.knee);
      await post(`scans/${study.id}/not-done`, c.tech, { reason: 'No show' }).expect(200);
      for (const id of [cbc, sugar, knee]) {
        expect((await requests(id))[0]!.status).toBe('CLOSED');
      }
      expect((await approve(made[1]!).expect(409)).body.reason).toBe('ALREADY_DECIDED');
      expect((await ask(sugar).expect(409)).body.reason).toBe('ORDER_CLOSED');
      expect((await ask(cbc).expect(409)).body.reason).toBe('ORDER_CLOSED');
    });

    /** Waits until another connection of this database is held up by a lock (at most five seconds). */
    async function somethingWaits(db: Client) {
      for (let tries = 0; tries < 100; tries += 1) {
        const { rows } = await db.query(
          `SELECT 1 FROM pg_locks l JOIN pg_stat_activity s ON s.pid = l.pid
            WHERE NOT l.granted AND s.datname = current_database()`,
        );
        if (rows.length > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error('nothing waited for a lock');
    }

    it('closes a request that is still being written when the scan is finished', async () => {
      const { a, ids } = await ordered('xray');
      const [scan] = ids as [string];
      const study = await studyOf(a.id, c.items.xray);
      await appDb.query('BEGIN');
      let finishing: Promise<{ status: number }>;
      try {
        await appDb.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
        await appDb.query(
          `INSERT INTO ipd_cancel_requests (id, tenant_id, branch_id, admission_id, ipd_order_id,
             reason, requested_by, requested_at, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, 'why', $6, now(), $1)`,
          [`slow-${a.id}`, c.h.tenant, c.h.main, a.id, scan, c.wardNurseId],
        );
        finishing = send(`/radiology/studies/${study.id}/complete`, c.tech, {}).then((r) => r);
        // the finish waits for the request: it cannot miss it
        await somethingWaits(appDb);
      } finally {
        await appDb.query('COMMIT');
      }
      expect((await finishing).status).toBe(200);
      expect((await requests(scan)).map((r) => r.status)).toEqual(['CLOSED']);
    });

    it('takes no request from who asks while the scan is being finished', async () => {
      const { a, ids } = await ordered('xray');
      const [scan] = ids as [string];
      const study = await studyOf(a.id, c.items.xray);
      await appDb.query('BEGIN');
      let asking: Promise<{ status: number; body: { reason?: string } }>;
      try {
        await appDb.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
        await appDb.query('SELECT 1 FROM ipd_admissions WHERE id = $1 FOR NO KEY UPDATE', [a.id]);
        asking = ask(scan).then((r) => r);
        await somethingWaits(appDb);
        await send(`/radiology/studies/${study.id}/complete`, c.tech, {}).expect(200);
      } finally {
        await appDb.query('COMMIT');
      }
      const answer = await asking;
      expect([answer.status, answer.body.reason]).toEqual([409, 'SCAN_DONE']);
      expect(await requests(scan)).toEqual([]);
    });

    it('keeps one answer when two things happen at once', async () => {
      for (let round = 0; round < 3; round += 1) {
        const { a, ids } = await ordered('xray', 'cbc');
        const [scan, lab] = ids as [string, string];
        const asked = await Promise.all([ask(scan), ask(scan, c.orderDoctor)]);
        expect(asked.map((r) => r.status).sort()).toEqual([201, 409]);
        const made = asked.find((r) => r.status === 201)!.body.id as string;
        const study = await studyOf(a.id, c.items.xray);
        const [approved, done] = await Promise.all([
          approve(made),
          send(`/radiology/studies/${study.id}/complete`, c.tech, {}),
        ]);
        expect([approved.status, done.status].sort()).toEqual([200, 409]);
        const [request] = await requests(scan);
        expect(request!.status).toBe(approved.status === 200 ? 'APPROVED' : 'CLOSED');

        const test = (await ask(lab).expect(201)).body.id as string;
        const [one, two] = await Promise.all([
          approve(test),
          post(`orders/${lab}/cancellation`, c.counter, { reason: 'Not needed' }),
        ]);
        expect([one.status, two.status].sort()).toEqual([200, 409]);
        expect(await live(a.id)).toEqual(approved.status === 200 ? [] : [XRAY]);
      }
    });

    it('keeps the admission and its orders from contradicting each other', async () => {
      const { a, ids } = await ordered('cbc');
      const made = (await ask(ids[0]!).expect(201)).body.id as string;
      // the admission cannot be cancelled, nor asked about, over a waiting order
      const asked = await post(`admissions/${a.id}/cancellation-requests`, c.reception, {
        reason: 'Wrong patient',
        idempotencyKey: key(),
      }).expect(409);
      expect(asked.body.reason).toBe('HAS_ORDERS');
      await approve(made).expect(200);
      await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    });

    it('refuses to cancel an admission with a finished free scan, with or without a work item', async () => {
      const { a } = await ordered('freeScan');
      const study = await studyOf(a.id, c.items.freeScan);
      await send(`/radiology/studies/${study.id}/complete`, c.tech, {}).expect(200);
      expect(await charges(a.id)).toEqual([]);
      const refused = await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Error' });
      expect([refused.status, refused.body.reason]).toEqual([409, 'HAS_ORDERS']);

      const off = { tenantId: c.h.tenant, module: { code: 'RADIOLOGY' } };
      await owner.branchModule.updateMany({ where: off, data: { enabledByIndigo: false } });
      try {
        const b = await ordered('freeScan', 'xray');
        for (const id of b.ids) await post(`orders/${id}/done`, c.wardNurse).expect(200);
        for (const token of [c.counter, c.admin]) {
          for (const id of b.ids) {
            const late = await post(`orders/${id}/cancellation`, token, { reason: 'No' });
            expect([late.status, late.body.reason]).toEqual([409, 'SCAN_DONE']);
          }
        }
        expect(await live(b.a.id)).toEqual([XRAY]);
        const [seen] = (await listed(b.a.id, c.admin)).orders;
        expect(seen).toMatchObject({ canCancel: false, doneScanNoCancel: true });
        const kept = await post(`admissions/${b.a.id}/cancel`, c.admin, { reason: 'Error' });
        expect(kept.body.reason).toBe('HAS_ORDERS');
        // the database holds it too
        await expect(
          appTx(
            `UPDATE ipd_orders SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = now(),
               cancel_reason = 'x' WHERE id = $1`,
            [b.ids[0], c.adminId],
          ),
        ).rejects.toThrow(/a scan already done is not cancelled/);
      } finally {
        await owner.branchModule.updateMany({ where: off, data: { enabledByIndigo: true } });
      }
    });

    it('holds the rules of a request in the database too', async () => {
      const { a, ids } = await ordered('cbc', 'xray');
      const [lab, scan] = ids as [string, string];
      let n = 0;
      const insert = (orderId: string) =>
        appTx(
          `INSERT INTO ipd_cancel_requests (id, tenant_id, branch_id, admission_id, ipd_order_id,
             reason, requested_by, requested_at, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, 'why', $6, now(), $1)`,
          [`raw-${a.id}-${(n += 1)}`, c.h.tenant, c.h.main, a.id, orderId, c.wardNurseId],
        );
      await insert(lab);
      await expect(insert(lab)).rejects.toThrow(/ipd_cancel_requests_one_waiting_order_key/);
      const study = await studyOf(a.id, c.items.xray);
      await send(`/radiology/studies/${study.id}/start`, c.tech, { contrastUsed: false }).expect(
        200,
      );
      await expect(insert(scan)).rejects.toThrow(/only a waiting order takes a cancel request/);

      const [request] = await requests(lab);
      const set = (values: string) =>
        appTx(
          `UPDATE ipd_cancel_requests SET ${values}, decided_by = $2, decided_at = now()
            WHERE id = $1`,
          [request!.id, c.adminId],
        );
      await expect(set(`status = 'APPROVED'`)).rejects.toThrow(/must leave the order cancelled/);
      await expect(set(`status = 'CLOSED'`)).rejects.toThrow(/no longer waits/);
      // the order of a request never changes, also for the owner
      await expect(
        owner.ipdCancelRequest.update({ where: { id: request!.id }, data: { ipdOrderId: scan } }),
      ).rejects.toThrow(/what was asked is never changed/);
    });
  });
});
