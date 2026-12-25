import type { INestApplication } from '@nestjs/common';
import type { Client } from 'pg';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma, createPgClient } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit, type IpdCast } from '../../database/ipd-test-kit';
import type { TokenService } from '../auth/token.service';
import { localDate } from '../opd-prices/local-date';

prepareTestEnv();

// 24 Nov 2026, 10:00 in Asia/Kolkata
const NOW = new Date('2026-11-24T04:30:00Z');
const TODAY = '2026-11-24';
const PRICE = 15_000;

describe('inpatient procedure items (hospigo_test)', () => {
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
  const { get, post, put, key, admit } = ipd;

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

  /** A priced item written straight into the tables. */
  async function item(
    c: IpdCast,
    code: string,
    name: string,
    extra: { kind?: 'INVESTIGATION' | 'PROCEDURE' | 'REGISTRATION'; category?: 'RADIOLOGY' } = {},
    paise: number | null = PRICE,
  ) {
    const row = await owner.chargeItem.create({
      data: {
        tenantId: c.h.tenant,
        code,
        name,
        kind: extra.kind ?? 'INVESTIGATION',
        ...(extra.category ? { category: extra.category, modality: 'XRAY' } : {}),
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
  }

  /** The IPD cast plus an outpatient doctor and reception, and a one-branch Admin. */
  async function hospital(label: string) {
    const c = await ipd.hospital(label);
    const branchAdmin = await kit.person(c.h, 'onebranch', [c.h.main], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    const desk = await kit.person(c.h, 'opdesk', [c.h.main, c.h.east], {
      scope: 'BRANCH',
      permissions: [
        'opd.visits.create',
        'opd.visits.read',
        'opd.billing.collect',
        'opd.billing.read',
        'opd.investigations.bill',
        'patients.registry.read',
      ],
    });
    const opdDoctor = async (branchId: string, code: string) => {
      const user = await kit.person(c.h, code.toLowerCase(), [branchId], {
        scope: 'BRANCH',
        permissions: [
          'opd.visits.read',
          'opd.notes.write',
          'opd.investigations.order',
          'opd.masters.read',
        ],
      });
      const profile = await owner.doctorProfile.create({
        data: { tenantId: c.h.tenant, userId: user.id, code, printedName: `Dr. ${code} Shetty` },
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
      return { token: user.token(branchId), userId: user.id, profileId: profile.id };
    };
    return {
      ...c,
      branchAdmin: branchAdmin.token(c.h.main),
      desk: desk.token(c.h.main),
      deskEast: desk.token(c.h.east),
      opd: await opdDoctor(c.h.main, 'DR101'),
      opdEast: await opdDoctor(c.h.east, 'DR102'),
    };
  }
  type Cast = Awaited<ReturnType<typeof hospital>>;

  let patients = 0;
  /** An outpatient visit in consultation, through the real routes. */
  async function consulting(c: Cast, east = false) {
    const branchId = east ? c.h.east : c.h.main;
    const desk = east ? c.deskEast : c.desk;
    const doctor = east ? c.opdEast : c.opd;
    patients += 1;
    const patient = await owner.patient.create({
      data: {
        tenantId: c.h.tenant,
        uhid: `OP${patients}-${c.h.code}`.slice(0, 40),
        registeredBranchId: branchId,
        name: `Suresh Patil ${patients}`,
        gender: 'M',
        createdBy: c.receptionId,
      },
    });
    const made = await send('/opd/visits', desk, {
      patientId: patient.id,
      doctorProfileId: doctor.profileId,
      visitType: 'NEW',
      idempotencyKey: key(),
    }).expect(201);
    await send(`/opd/visits/${made.body.id}/start`, doctor.token).expect(200);
    return { id: made.body.id as string, doctor: doctor.token };
  }

  const order = (visit: { id: string; doctor: string }, ids: string[]) =>
    save(`/opd/visits/${visit.id}/investigations`, visit.doctor, { chargeItemIds: ids });
  const ordersOf = async (c: Cast, visitId: string, token = c.desk) =>
    Object.fromEntries(
      (await read(`/opd/visits/${visitId}/investigations`, token).expect(200)).body.orders.map(
        (o: { chargeItemId: string; id: string; status: string }) => [o.chargeItemId, o],
      ),
    ) as Record<string, { id: string; status: string }>;
  const notTaken = (visitId: string, token: string, orderIds: string[], reason = 'Not coming') =>
    send(`/opd/visits/${visitId}/investigations/not-taken`, token, {
      notTaken: orderIds.map((orderId) => ({ orderId, reason })),
    });

  const newItem = (code: string, extra: object = {}) => ({
    code,
    name: `${code} injection`,
    pricePaise: PRICE,
    effectiveFrom: TODAY,
    ...extra,
  });
  const add = async (c: Cast, code: string, extra: object = {}) =>
    (await post('procedure-items', c.admin, newItem(code, extra)).expect(201)).body.id as string;
  const listed = async (c: Cast, token = c.admin) =>
    (await get('procedure-items', token).expect(200)).body;
  const audits = (c: Cast, action: string) =>
    owner.auditLog.findMany({ where: { tenantId: c.h.tenant, action, result: 'SUCCESS' } });

  it('is added, renamed, switched and priced only by who holds the set-up right in every branch', async () => {
    const c = await hospital('PA');
    const id = await add(c, 'INJ');
    const view = await listed(c);
    expect(view).toEqual({
      today: TODAY,
      canEdit: true,
      items: [
        {
          id,
          code: 'INJ',
          name: 'INJ injection',
          active: true,
          used: false,
          pricePaise: PRICE,
          next: null,
        },
      ],
    });
    // the one-branch Admin sees the list and the history, and changes nothing
    expect(await listed(c, c.branchAdmin)).toMatchObject({ canEdit: false });
    await get(`procedure-items/${id}/prices`, c.branchAdmin).expect(200);
    const changes = [
      () => post('procedure-items', c.branchAdmin, newItem('DRS')),
      () => put(`procedure-items/${id}`, c.branchAdmin, { active: false }),
      () =>
        post(`procedure-items/${id}/prices`, c.branchAdmin, {
          pricePaise: 100,
          effectiveFrom: TODAY,
        }),
      () => post(`procedure-items/${id}/move`, c.branchAdmin),
      () => get('procedure-items/movable', c.branchAdmin),
    ];
    for (const change of changes) {
      const res = await change().expect(403);
      expect(res.body.code).toBe('BRANCH_SCOPE_FORBIDDEN');
    }
    for (const token of [c.nurse, c.reception, c.doctor, c.nobody, c.desk]) {
      await get('procedure-items', token).expect(403);
      await get(`procedure-items/${id}/prices`, token).expect(403);
      await post('procedure-items', token, newItem('DRS')).expect(403);
      await put(`procedure-items/${id}`, token, { active: false }).expect(403);
      await post(`procedure-items/${id}/prices`, token, newItem('X')).expect(403);
      await post(`procedure-items/${id}/move`, token).expect(403);
      await get('procedure-items/movable', token).expect(403);
    }
    expect(await owner.chargeItem.count({ where: { tenantId: c.h.tenant } })).toBe(1);
    expect(await owner.chargeItemPrice.count({ where: { tenantId: c.h.tenant } })).toBe(1);

    // the module switched off for the branch closes every route
    await owner.branchModule.updateMany({
      where: { tenantId: c.h.tenant, branchId: c.h.main, module: { code: 'IPD' } },
      data: { restrictedByHospital: true },
    });
    await get('procedure-items', c.admin).expect(403);
    await post('procedure-items', c.admin, newItem('DRS')).expect(403);
  });

  it('keeps one code once, and a price of at least one paisa dated like every price', async () => {
    const c = await hospital('PB');
    await item(c, 'CBC', 'Complete blood count');
    const id = await add(c, 'INJ');
    // the code of another item, in any case, and a double press
    for (const code of ['INJ', 'inj', 'cbc']) {
      const res = await post('procedure-items', c.admin, newItem(code)).expect(409);
      expect(res.body.reason).toBe('CODE_USED');
    }
    const two = await Promise.all([
      post('procedure-items', c.admin, newItem('NEB')),
      post('procedure-items', c.admin, newItem('NEB')),
    ]);
    expect(two.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await owner.chargeItem.count({ where: { tenantId: c.h.tenant, code: 'NEB' } })).toBe(1);
    const bad: [object, string, string][] = [
      [{ code: 'A B' }, 'code', 'CODE_INVALID'],
      [{ name: ' ' }, 'name', 'REQUIRED'],
      [{ pricePaise: 0 }, 'pricePaise', 'OUT_OF_RANGE'],
      [{ pricePaise: 1.5 }, 'pricePaise', 'NOT_A_WHOLE_NUMBER'],
      [{ effectiveFrom: '2026-13-01' }, 'effectiveFrom', 'DATE_INVALID'],
      [{ kind: 'INVESTIGATION' }, 'kind', 'UNKNOWN_FIELD'],
    ];
    for (const [extra, field, reason] of bad) {
      const res = await post('procedure-items', c.admin, newItem('DRS', extra)).expect(400);
      expect(res.body).toMatchObject({ field, reason });
    }
    expect(await owner.chargeItem.count({ where: { tenantId: c.h.tenant, code: 'DRS' } })).toBe(0);

    const price = (pricePaise: number, effectiveFrom: string) =>
      post(`procedure-items/${id}/prices`, c.admin, { pricePaise, effectiveFrom });
    const past = await price(20_000, '2026-11-23').expect(400);
    expect(past.body).toMatchObject({ field: 'effectiveFrom', reason: 'DATE_IN_PAST' });
    // the same price again changes nothing; two at once on one date keep one of them
    expect((await price(PRICE, '2026-12-01').expect(200)).body).toEqual({ id, changed: false });
    const race = await Promise.all([price(20_000, '2026-12-01'), price(25_000, '2026-12-01')]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(race.find((r) => r.status === 400)!.body.reason).toBe('VERSION_EXISTS');
    const early = await price(30_000, TODAY).expect(400);
    expect(early.body.reason).toBe('DATE_BEFORE_LATEST');
    const history = (await get(`procedure-items/${id}/prices`, c.admin).expect(200)).body.items;
    expect(history).toHaveLength(2);
    expect(history.map((h: { inEffect: boolean }) => h.inEffect)).toEqual([false, true]);
    expect((await listed(c)).items[0]).toMatchObject({
      pricePaise: PRICE,
      next: { pricePaise: expect.any(Number) },
    });
    // the line says who and which item, never the amount or the name
    const lines = [
      ...(await audits(c, 'IPD_PROCEDURE_CREATE')),
      ...(await audits(c, 'IPD_PROCEDURE_PRICE_UPDATE')),
    ];
    expect(lines).toHaveLength(5);
    expect((await audits(c, 'IPD_PROCEDURE_CREATE')).map((l) => l.entityLabel).sort()).toEqual([
      'INJ',
      'NEB',
    ]);
    for (const line of lines) {
      expect(JSON.stringify(line.metadata)).not.toMatch(/Paise|injection|15000|20000|25000/);
    }
    // with no amount in it, a price line says which item only by its code: the two of the create, and the change
    expect(
      (await audits(c, 'IPD_PROCEDURE_PRICE_UPDATE')).map((l) => l.entityLabel).sort(),
    ).toEqual(['INJ', 'INJ', 'NEB']);
    // the same amount again wrote no price line: the central line of that request names the item too
    expect(await audits(c, 'POST /ipd/procedure-items/:id/prices')).toEqual([
      expect.objectContaining({ entityLabel: 'INJ' }),
    ]);
    expect(await audits(c, 'OPD_PRICE_CHANGE')).toHaveLength(0);
  });

  it('never renames, switches or prices a lab test, a scan or the registration fee', async () => {
    const c = await hospital('PO');
    const others = [
      await item(c, 'CBC', 'Complete blood count'),
      await item(c, 'XR1', 'X-ray chest', { category: 'RADIOLOGY' }),
      await item(c, 'REG', 'Registration', { kind: 'REGISTRATION' }),
    ];
    const rowsNow = () =>
      owner.chargeItem.findMany({
        where: { tenantId: c.h.tenant },
        include: { prices: true },
        orderBy: { code: 'asc' },
      });
    const before = await rowsNow();
    for (const id of others) {
      await put(`procedure-items/${id}`, c.admin, { active: false }).expect(404);
      await put(`procedure-items/${id}`, c.admin, { name: 'Other name' }).expect(404);
      await post(`procedure-items/${id}/prices`, c.admin, {
        pricePaise: 100,
        effectiveFrom: TODAY,
      }).expect(404);
      await get(`procedure-items/${id}/prices`, c.admin).expect(404);
    }
    expect(await rowsNow()).toEqual(before);
  });

  it('charges a back-dated procedure the price of its date, not the price of today', async () => {
    const c = await hospital('PQ');
    const later = 22_000;
    const id = await item(c, 'INJ', 'Injection', { kind: 'PROCEDURE' });
    // from the first moment of today in the hospital: not yet in force at any time yesterday
    await owner.chargeItemPrice.create({
      data: {
        tenantId: c.h.tenant,
        chargeItemId: id,
        amountPaise: later,
        effectiveFrom: new Date('2026-11-23T18:30:00Z'),
        createdBy: c.receptionId,
      },
    });
    const a = await admit(c, 2);
    const write = async (date: string) =>
      (
        await post(`admissions/${a.id}/tally`, c.nurse, {
          date,
          kind: 'PROCEDURE',
          chargeItemId: id,
          doctorId: c.doctorId,
          quantity: 2,
          idempotencyKey: key(),
        }).expect(201)
      ).body.id as string;
    const yesterday = await write('2026-11-23');
    const today = await write(TODAY);

    const view = (await get(`admissions/${a.id}/tally`, c.reception).expect(200)).body.entries;
    const shown = new Map(
      view.map((e: { id: string; amountPaise: number }) => [e.id, e.amountPaise]),
    );
    expect([shown.get(yesterday), shown.get(today)]).toEqual([2 * PRICE, 2 * later]);

    await post('tally/sign', c.doctor, { entryIds: [yesterday, today] }).expect(200);
    const charged = async (tallyEntryId: string) =>
      (await owner.ipdCharge.findFirstOrThrow({ where: { tallyEntryId } })).amountPaise;
    expect([await charged(yesterday), await charged(today)]).toEqual([2 * PRICE, 2 * later]);
  });

  it('is invisible to another hospital', async () => {
    const c = await hospital('PC');
    const stranger = await hospital('PD');
    const id = await add(c, 'INJ');
    const lab = await item(c, 'CBC', 'Complete blood count');
    expect((await listed(stranger)).items).toEqual([]);
    await get(`procedure-items/${id}/prices`, stranger.admin).expect(404);
    await put(`procedure-items/${id}`, stranger.admin, { active: false }).expect(404);
    await post(`procedure-items/${id}/prices`, stranger.admin, {
      pricePaise: 100,
      effectiveFrom: TODAY,
    }).expect(404);
    await post(`procedure-items/${lab}/move`, stranger.admin).expect(404);
    expect((await get('procedure-items/movable', stranger.admin).expect(200)).body.items).toEqual(
      [],
    );
    expect(await owner.chargeItem.findUniqueOrThrow({ where: { id: lab } })).toMatchObject({
      kind: 'INVESTIGATION',
    });
  });

  it('is left out of every outpatient, radiology and Indigo list', async () => {
    const c = await hospital('PE');
    const lab = await item(c, 'CBC', 'Complete blood count');
    const id = await add(c, 'INJ');

    const visit = await consulting(c);
    const found = (
      await read('/opd/investigations/tests?q=&limit=50', visit.doctor).expect(200)
    ).body.items.map((i: { id: string }) => i.id);
    expect(found).toEqual([lab]);
    const refused = await order(visit, [id]).expect(404);
    expect(refused.body.code).toBe('TEST_NOT_FOUND');

    const prices = (await read('/opd/prices?pageSize=100', c.admin).expect(200)).body.items;
    expect(prices.map((p: { itemId: string | null }) => p.itemId).filter(Boolean)).toEqual([lab]);
    await read(`/opd/prices/history?itemId=${id}`, c.admin).expect(404);
    const reprice = await send(`/opd/prices/items/${id}`, c.admin, { amountPaise: 1 }).expect(404);
    expect(reprice.body.code).toBe('PRICE_ITEM_NOT_FOUND');
    expect(await owner.chargeItemPrice.count({ where: { chargeItemId: id } })).toBe(1);

    const tests = (await read('/settings/tests?pageSize=100', c.admin).expect(200)).body.items;
    expect(tests.map((t: { id: string }) => t.id)).toEqual([lab]);
    await save(`/settings/tests/${id}`, c.admin, {
      category: 'RADIOLOGY',
      modality: 'XRAY',
    }).expect(404);

    const filters = (await read('/opd/reports/filters', c.admin).expect(200)).body.tests;
    expect(filters.map((t: { code: string }) => t.code)).toEqual(['CBC']);
    await read(`/opd/reports/daily-collection?date=${TODAY}&test=INJ`, c.admin).expect(400);

    const indigo = await owner.hqUser.create({
      data: {
        email: `proc-hq-${c.h.code}@example.test`.toLowerCase(),
        displayName: 'Ravi Kulkarni',
        passwordHash: 'x',
        indigoRole: 'OWNER',
        mustChangePassword: false,
      },
    });
    const readiness = await read(
      `/indigo/hospitals/${c.h.tenant}/imports/readiness`,
      tokens.signHqAccess({ userId: indigo.id }),
    ).expect(200);
    expect(readiness.body.counts.tests).toBe(1);
  });

  it('is picked on the tally under its own heading, charged when signed, and then keeps its name', async () => {
    const c = await hospital('PF');
    const lab = await item(c, 'CBC', 'Complete blood count');
    const scan = await item(c, 'XR1', 'X-ray chest', { category: 'RADIOLOGY' });
    const registration = await item(c, 'REG', 'Registration', { kind: 'REGISTRATION' });
    const id = await add(c, 'INJ');
    const picks = (await get('procedures', c.admin).expect(200)).body.items;
    // tests and scans are ordered from the file now, so the tally offers procedures only
    expect(picks).toEqual([{ id, name: 'INJ injection', group: 'PROCEDURE', pricePaise: PRICE }]);

    // unused: it may be renamed; the same name again writes nothing
    await put(`procedure-items/${id}`, c.admin, { name: 'Injection' }).expect(200);
    await put(`procedure-items/${id}`, c.admin, { name: 'Injection' }).expect(200);
    expect(await audits(c, 'IPD_PROCEDURE_UPDATE')).toHaveLength(1);

    const a = await admit(c, 2);
    const entry = (chargeItemId: string) => ({
      date: '2026-11-23',
      kind: 'PROCEDURE',
      chargeItemId,
      doctorId: c.doctorId,
      quantity: 2,
      idempotencyKey: key(),
    });
    const refused = await post(`admissions/${a.id}/tally`, c.nurse, entry(registration)).expect(
      400,
    );
    expect(refused.body.reason).toBe('PROCEDURE_UNKNOWN');
    for (const test of [lab, scan]) {
      await post(`admissions/${a.id}/tally`, c.nurse, entry(test)).expect(400);
    }
    const written = await post(`admissions/${a.id}/tally`, c.nurse, entry(id)).expect(201);
    await post('tally/sign', c.doctor, { entryIds: [written.body.id] }).expect(200);
    expect(
      await owner.ipdCharge.findFirstOrThrow({ where: { tallyEntryId: written.body.id } }),
    ).toMatchObject({
      kind: 'PROCEDURE',
      amountPaise: 2 * PRICE,
      descriptionSnapshot: 'Injection',
    });

    expect((await listed(c)).items[0]).toMatchObject({ used: true });
    const rename = await put(`procedure-items/${id}`, c.admin, { name: 'Other' }).expect(409);
    expect(rename.body.reason).toBe('ITEM_USED');

    // switched off: not offered, not added, not priced; on again it is
    await put(`procedure-items/${id}`, c.admin, { active: false }).expect(200);
    expect(
      (await get('procedures', c.nurse).expect(200)).body.items.map((p: { id: string }) => p.id),
    ).toEqual([]);
    const off = await post(`admissions/${a.id}/tally`, c.nurse, entry(id)).expect(400);
    expect(off.body.reason).toBe('PROCEDURE_UNKNOWN');
    const priceOff = await post(`procedure-items/${id}/prices`, c.admin, {
      pricePaise: 100,
      effectiveFrom: '2026-12-01',
    }).expect(409);
    expect(priceOff.body.reason).toBe('ITEM_SWITCHED_OFF');
    await put(`procedure-items/${id}`, c.admin, { active: true }).expect(200);
    await post(`admissions/${a.id}/tally`, c.nurse, entry(id)).expect(201);
  });

  it('takes a test as not taken without a bill, also when it is the only one of the visit', async () => {
    const c = await hospital('PG');
    const stranger = await hospital('PH');
    const cbc = await item(c, 'CBC', 'Complete blood count');
    const visit = await consulting(c);
    await order(visit, [cbc]).expect(200);
    const id = (await ordersOf(c, visit.id))[cbc]!.id;

    await notTaken(visit.id, visit.doctor, [id]).expect(403);
    await notTaken(visit.id, c.deskEast, [id]).expect(404);
    await notTaken(visit.id, stranger.desk, [id]).expect(404);
    await notTaken(visit.id, c.desk, [id], '   ').expect(400);
    await notTaken(visit.id, c.desk, []).expect(400);
    await notTaken(visit.id, c.desk, [id, id]).expect(400);
    await notTaken(visit.id, c.desk, [id, 'not-an-order']).expect(409);
    expect((await ordersOf(c, visit.id))[cbc]!.status).toBe('ORDERED');

    const done = await notTaken(visit.id, c.desk, [id], 'Done elsewhere').expect(200);
    expect(done.body.orders).toEqual([
      expect.objectContaining({
        id,
        status: 'NOT_TAKEN',
        notTakenReason: 'Done elsewhere',
        billNumber: null,
      }),
    ]);
    const again = await notTaken(visit.id, c.desk, [id]).expect(409);
    expect(again.body.code).toBe('ORDERS_NOT_AVAILABLE');
    expect(
      await owner.bill.count({ where: { visitId: visit.id, billType: 'INVESTIGATION' } }),
    ).toBe(0);
    expect((await read('/opd/investigations/pending', c.desk).expect(200)).body.items).toEqual([]);
    const lines = await audits(c, 'OPD_INVESTIGATION_NOT_TAKEN');
    expect(lines.map((l) => l.metadata)).toEqual([{ count: 1 }]);

    // billed and not taken at the same moment: one of the two wins
    for (let round = 0; round < 3; round += 1) {
      const next = await consulting(c);
      await order(next, [cbc]).expect(200);
      const orderId = (await ordersOf(c, next.id))[cbc]!.id;
      const [billed, declined] = await Promise.all([
        send(`/opd/visits/${next.id}/investigation-bills`, c.desk, {
          orderIds: [orderId],
          idempotencyKey: key(),
          expectedTotalPaise: PRICE,
        }),
        notTaken(next.id, c.desk, [orderId]),
      ]);
      expect([billed.status === 201, declined.status === 200].filter(Boolean)).toHaveLength(1);
      const status = (await ordersOf(c, next.id))[cbc]!.status;
      expect(status).toBe(billed.status === 201 ? 'BILLED' : 'NOT_TAKEN');
    }
  });

  it('takes as not taken only the orders of that visit in that branch', async () => {
    const c = await hospital('PR');
    const cbc = await item(c, 'CBC', 'Complete blood count');
    const first = await consulting(c);
    const second = await consulting(c);
    const east = await consulting(c, true);
    for (const visit of [first, second, east]) {
      await order(visit, [cbc]).expect(200);
    }
    const own = (await ordersOf(c, first.id))[cbc]!.id;
    const ofAnotherVisit = (await ordersOf(c, second.id))[cbc]!.id;
    const ofEast = (await ordersOf(c, east.id, c.deskEast))[cbc]!.id;

    for (const ids of [[ofAnotherVisit], [ofEast], [own, ofEast]]) {
      const res = await notTaken(first.id, c.desk, ids).expect(409);
      expect(res.body.code).toBe('ORDERS_NOT_AVAILABLE');
    }
    const left = await owner.investigationOrder.findMany({
      where: { id: { in: [own, ofAnotherVisit, ofEast] } },
      select: { status: true },
    });
    expect(left.map((o) => o.status)).toEqual(['ORDERED', 'ORDERED', 'ORDERED']);
    expect(await audits(c, 'OPD_INVESTIGATION_NOT_TAKEN')).toEqual([]);
  });

  it('moves a lab test with its code and prices once no order waits, and never a scan or the fee', async () => {
    const c = await hospital('PI');
    const shot = await item(c, 'INJ', 'Injection');
    const cbc = await item(c, 'CBC', 'Complete blood count');
    const tsh = await item(c, 'TSH', 'Thyroid test');
    const scan = await item(c, 'XR1', 'X-ray chest', { category: 'RADIOLOGY' });
    const registration = await item(c, 'REG', 'Registration', { kind: 'REGISTRATION' });
    for (const other of [scan, registration]) {
      const res = await post(`procedure-items/${other}/move`, c.admin).expect(409);
      expect(res.body.reason).toBe('NOT_MOVABLE');
    }

    // billed once, then waiting in the other branch, then on an open visit
    const paid = await consulting(c);
    await order(paid, [shot]).expect(200);
    await send(`/opd/visits/${paid.id}/investigation-bills`, c.desk, {
      orderIds: [(await ordersOf(c, paid.id))[shot]!.id],
      idempotencyKey: key(),
    }).expect(201);
    const east = await consulting(c, true);
    await order(east, [shot]).expect(200);

    const movable = async (q = '') =>
      (await get(`procedure-items/movable?q=${q}`, c.admin).expect(200)).body.items;
    expect((await movable()).map((m: { code: string }) => m.code)).toEqual(['CBC', 'INJ', 'TSH']);
    expect(await movable('inj')).toEqual([
      {
        id: shot,
        code: 'INJ',
        name: 'Injection',
        active: true,
        pricePaise: PRICE,
        waitingOrders: 1,
      },
    ]);
    const waiting = await post(`procedure-items/${shot}/move`, c.admin).expect(409);
    expect(waiting.body).toMatchObject({ reason: 'ORDERS_WAITING', waiting: 1 });
    await notTaken(east.id, c.deskEast, [
      (await ordersOf(c, east.id, c.deskEast))[shot]!.id,
    ]).expect(200);

    // an entry written while it was a lab test still signs afterwards
    const a = await admit(c, 2);
    // such lines can no longer be written; this one stands for those written before
    const [, , old] = await owner.$transaction([
      owner.$executeRawUnsafe(`ALTER TABLE ipd_tally_entries DISABLE TRIGGER USER`),
      owner.$executeRawUnsafe(`SELECT 1`),
      owner.ipdTallyEntry.create({
        data: {
          tenantId: c.h.tenant,
          branchId: c.h.main,
          admissionId: a.id,
          tallyDate: new Date('2026-11-23'),
          kind: 'PROCEDURE',
          doctorProfileId: c.doctorId,
          quantity: 1,
          chargeItemId: shot,
          idempotencyKey: key(),
          createdBy: c.nurseId,
          createdAt: NOW,
        },
      }),
      owner.$executeRawUnsafe(`ALTER TABLE ipd_tally_entries ENABLE TRIGGER USER`),
    ]);
    const written = { body: { id: old.id } };

    const twice = await Promise.all([
      post(`procedure-items/${shot}/move`, c.admin),
      post(`procedure-items/${shot}/move`, c.admin),
    ]);
    expect(twice.map((r) => r.status)).toEqual([200, 200]);
    expect(await audits(c, 'IPD_PROCEDURE_MOVE')).toHaveLength(1);
    expect(await owner.chargeItem.findUniqueOrThrow({ where: { id: shot } })).toMatchObject({
      code: 'INJ',
      name: 'Injection',
      kind: 'PROCEDURE',
    });
    expect((await listed(c)).items).toEqual([
      expect.objectContaining({ id: shot, code: 'INJ', pricePaise: PRICE, used: true }),
    ]);
    await post('tally/sign', c.doctor, { entryIds: [written.body.id] }).expect(200);
    expect(
      await owner.ipdCharge.findFirstOrThrow({ where: { tallyEntryId: written.body.id } }),
    ).toMatchObject({ amountPaise: PRICE, descriptionSnapshot: 'Injection' });

    // past bills stay, and the report can still be narrowed to the code
    const filters = (await read('/opd/reports/filters', c.admin).expect(200)).body.tests;
    // the scan was always offered there; the moved item stays because it has a past bill
    expect(filters.map((t: { code: string }) => t.code).sort()).toEqual([
      'CBC',
      'INJ',
      'TSH',
      'XR1',
    ]);
    // a bill is dated by the database, so the report is asked on that day
    const { billDate } = await owner.bill.findFirstOrThrow({
      where: { visitId: paid.id, billType: 'INVESTIGATION' },
    });
    clock.set(billDate);
    const day = localDate(billDate, 'Asia/Kolkata');
    const report = await read(`/opd/reports/daily-collection?date=${day}&test=INJ`, c.admin).expect(
      200,
    );
    clock.set(NOW);
    expect(report.body.byTest).toEqual([
      { key: 'INJ', name: 'Injection', count: 1, billedPaise: PRICE },
    ]);

    // the doctor adds another test to a visit that already holds the moved one
    const open = await consulting(c);
    await order(open, [cbc]).expect(200);
    await notTaken(open.id, c.desk, [(await ordersOf(c, open.id))[cbc]!.id]).expect(200);
    await post(`procedure-items/${cbc}/move`, c.admin).expect(200);
    const saved = await order(open, [cbc, tsh]).expect(200);
    expect(saved.body.orders.map((o: { chargeItemId: string }) => o.chargeItemId)).toEqual([
      cbc,
      tsh,
    ]);
    // but cannot newly order one
    const fresh = await consulting(c);
    await order(fresh, [cbc]).expect(404);

    // the same when the completed note is amended
    await save(`/opd/visits/${open.id}/consultation`, open.doctor, {
      complaints: 'Fever',
    }).expect(200);
    await send(`/opd/visits/${open.id}/complete`, open.doctor, {}).expect(200);
    const fbs = await item(c, 'FBS', 'Blood sugar');
    await send(`/opd/visits/${open.id}/consultation/amend`, c.admin, {
      reason: 'One more test',
      addTestIds: [cbc, fbs],
    }).expect(201);
    expect(Object.keys(await ordersOf(c, open.id))).toEqual(expect.arrayContaining([cbc, fbs]));
    await send(`/opd/visits/${open.id}/consultation/amend`, c.admin, {
      reason: 'One more',
      addTestIds: [shot],
    }).expect(404);
  });

  // ------------------------------------------------------------------ the database, by hand

  type Sql = [string, unknown[]];
  let rows = 0;
  const rowId = () => `byhand-${Date.now()}-${(rows += 1)}`;

  const setKind = (id: string, kind: string): Sql => [
    `UPDATE charge_items SET kind = $2::charge_item_kind, updated_at = now() WHERE id = $1`,
    [id, kind],
  ];
  const orderRow = (
    c: Cast,
    visitId: string,
    chargeItemId: string,
    code: string,
    name: string,
  ): Sql => [
    `INSERT INTO investigation_orders (id, tenant_id, branch_id, visit_id, doctor_profile_id, charge_item_id,
       code_snapshot, name_snapshot, ordered_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      rowId(),
      c.h.tenant,
      c.h.main,
      visitId,
      c.opd.profileId,
      chargeItemId,
      code,
      name,
      c.opd.userId,
    ],
  ];

  async function begin(login: Client, tenant: string, isolation = 'READ COMMITTED') {
    await login.query(`BEGIN ISOLATION LEVEL ${isolation}`);
    await login.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  }
  /** One statement in a transaction of that hospital that is always rolled back; how many rows it changed. */
  async function tried(login: Client, tenant: string, sql: Sql, isolation?: string) {
    await begin(login, tenant, isolation);
    try {
      return (await login.query(...sql)).rowCount;
    } finally {
      await login.query('ROLLBACK');
    }
  }
  async function withLogins(run: (login: Client, who: 'owner' | 'app') => Promise<void>) {
    for (const who of ['owner', 'app'] as const) {
      const login = createPgClient(who);
      await login.connect();
      try {
        await run(login, who);
      } finally {
        await login.end();
      }
    }
  }

  it("holds in the database: an item's type only goes from lab test to procedure, with no order waiting", async () => {
    const c = await hospital('PJ');
    const stranger = await hospital('PK');
    const free = await item(c, 'DRS', 'Dressing');
    const ordered = await item(c, 'CBC', 'Complete blood count');
    const scan = await item(c, 'XR1', 'X-ray chest', { category: 'RADIOLOGY' });
    const registration = await item(c, 'REG', 'Registration', { kind: 'REGISTRATION' });
    const done = await item(c, 'INJ', 'Injection', { kind: 'PROCEDURE' });
    // waiting in the other branch
    const east = await consulting(c, true);
    await order(east, [ordered]).expect(200);

    await withLogins(async (login, who) => {
      const change = (id: string, kind: string, level?: string) =>
        tried(login, c.h.tenant, setKind(id, kind), level);
      expect(await change(free, 'PROCEDURE')).toBe(1);
      for (const [id, kind] of [
        [scan, 'PROCEDURE'],
        [registration, 'PROCEDURE'],
        [registration, 'INVESTIGATION'],
        [done, 'INVESTIGATION'],
        [done, 'REGISTRATION'],
        [free, 'REGISTRATION'],
      ] as const) {
        await expect(change(id, kind)).rejects.toThrow(/only changes from a lab test/);
      }
      await expect(change(ordered, 'PROCEDURE')).rejects.toThrow(/waiting OPD order/);
      for (const level of ['REPEATABLE READ', 'SERIALIZABLE']) {
        await expect(change(free, 'PROCEDURE', level)).rejects.toThrow(/read committed/);
      }
      // another hospital's item is not there at all for the application
      if (who === 'app') {
        expect(await tried(login, stranger.h.tenant, setKind(free, 'PROCEDURE'))).toBe(0);
      }
    });
    // a procedure is never a scan
    await expect(
      owner.chargeItem.update({
        where: { id: done },
        data: { category: 'RADIOLOGY', modality: 'XRAY' },
      }),
    ).rejects.toThrow(/charge_items_radiology_is_test_chk/);
    expect(
      await owner.chargeItem.count({ where: { tenantId: c.h.tenant, kind: 'PROCEDURE' } }),
    ).toBe(1);
  });

  it('holds in the database: the tally takes a procedure, never the registration fee; OPD never orders one', async () => {
    const c = await hospital('PL');
    const done = await item(c, 'INJ', 'Injection', { kind: 'PROCEDURE' });
    const registration = await item(c, 'REG', 'Registration', { kind: 'REGISTRATION' });
    const a = await admit(c, 2);
    const entryRow = (chargeItemId: string): Sql => [
      `INSERT INTO ipd_tally_entries (id, tenant_id, branch_id, admission_id, tally_date, kind,
         doctor_profile_id, quantity, charge_item_id, idempotency_key, created_by)
       VALUES ($1, $2, $3, $4, '2026-11-23', 'PROCEDURE', $5, 1, $6, $1, $7)`,
      [rowId(), c.h.tenant, c.h.main, a.id, c.doctorId, chargeItemId, c.nurseId],
    ];
    const visit = await consulting(c);
    await withLogins(async (login) => {
      expect(await tried(login, c.h.tenant, entryRow(done))).toBe(1);
      await expect(tried(login, c.h.tenant, entryRow(registration))).rejects.toThrow(
        /one of the priced items/,
      );
      await expect(
        tried(login, c.h.tenant, orderRow(c, visit.id, done, 'INJ', 'Injection')),
      ).rejects.toThrow(/only an active test/);
    });
  });

  /** What `later` does while `first` holds its row: still waiting, and then how it ended. */
  async function behind(first: Client, later: () => Promise<unknown>) {
    const outcome = later().then(
      () => 'done',
      (error: Error) => error.message,
    );
    const soFar = await Promise.race([
      outcome,
      new Promise<string>((resolve) => setTimeout(() => resolve('waiting'), 700)),
    ]);
    await first.query('COMMIT');
    return { soFar, ended: await outcome };
  }

  it('does not rename an item while its first use is being written', async () => {
    const c = await hospital('PN');
    const id = await add(c, 'INJ');
    const a = await admit(c, 2);
    const writer = createPgClient('owner');
    await writer.connect();
    try {
      await begin(writer, c.h.tenant);
      await writer.query(
        `INSERT INTO ipd_tally_entries (id, tenant_id, branch_id, admission_id, tally_date, kind,
           doctor_profile_id, quantity, charge_item_id, idempotency_key, created_by)
         VALUES ($1, $2, $3, $4, '2026-11-23', 'PROCEDURE', $5, 1, $6, $1, $7)`,
        [rowId(), c.h.tenant, c.h.main, a.id, c.doctorId, id, c.nurseId],
      );
      let status = 0;
      const rename = await behind(writer, async () => {
        const res = await put(`procedure-items/${id}`, c.admin, { name: 'Other name' });
        status = res.status;
      });
      expect(rename.soFar).toBe('waiting');
      expect(status).toBe(409);
    } finally {
      await writer.end();
    }
    expect((await listed(c)).items[0]).toMatchObject({ name: 'INJ injection', used: true });
  });

  it('never lets an order and a move pass each other', async () => {
    const c = await hospital('PM');
    const first = await item(c, 'DRS', 'Dressing');
    const second = await item(c, 'NEB', 'Nebulisation');
    const visit = await consulting(c);
    const mover = createPgClient('owner');
    const doctor = createPgClient('app');
    await mover.connect();
    await doctor.connect();
    try {
      // the move is being saved: the order waits, then is refused
      await begin(mover, c.h.tenant);
      await mover.query(...setKind(first, 'PROCEDURE'));
      await begin(doctor, c.h.tenant);
      const ordered = await behind(mover, () =>
        doctor.query(...orderRow(c, visit.id, first, 'DRS', 'Dressing')),
      );
      await doctor.query('ROLLBACK');
      expect(ordered.soFar).toBe('waiting');
      expect(ordered.ended).toMatch(/only an active test/);

      // the order is being saved: the move waits, then is refused
      await begin(doctor, c.h.tenant);
      await doctor.query(...orderRow(c, visit.id, second, 'NEB', 'Nebulisation'));
      await begin(mover, c.h.tenant);
      const moved = await behind(doctor, () => mover.query(...setKind(second, 'PROCEDURE')));
      await mover.query('ROLLBACK');
      expect(moved.soFar).toBe('waiting');
      expect(moved.ended).toMatch(/waiting OPD order/);
    } finally {
      await mover.end();
      await doctor.end();
    }
    expect(await owner.investigationOrder.count({ where: { chargeItemId: first } })).toBe(0);
  });
});
