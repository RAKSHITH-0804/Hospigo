import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { IP_NUMBER_FORMAT, IP_RESET_DEFAULT, ipResetToStored } from '../numbering/ip-number';

prepareTestEnv();

type Cast = {
  h: KitHospital;
  admin: string;
  reception: string;
  reader: string;
  nurse: string;
  receptionEast: string;
  userId: string;
  doctorId: string;
  general: string;
  deluxe: string;
  beds: string[];
};

// 24 Nov 2026, 10:00 in Asia/Kolkata
const NOW = new Date('2026-11-24T04:30:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

// per day, in paise
const GENERAL = 100_000;
const DELUXE = 200_000;
const NURSING = 50_000;
const DUTY = 30_000;
const PER_DAY = GENERAL + NURSING + DUTY;

describe('IPD charges and discounts (hospigo_test)', () => {
  jest.setTimeout(120_000);

  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const get = (path: string, token: string) => http().get(`/ipd/${path}`).set(auth(token));
  const post = (path: string, token: string, body: object = {}) =>
    http().post(`/ipd/${path}`).set(auth(token)).send(body);
  const key = () => `money-${(seq += 1)}-${Date.now()}`;

  async function hospital(label: string): Promise<Cast> {
    const h = await kit.hospital(label);
    const ipd = await owner.module.upsert({
      where: { code: 'IPD' },
      create: { code: 'IPD', name: 'Inpatient' },
      update: { isActive: true },
    });
    await owner.hospitalModuleSubscription.create({
      data: { tenantId: h.tenant, moduleId: ipd.id },
    });
    for (const branchId of [h.main, h.east]) {
      await owner.branchModule.create({
        data: { tenantId: h.tenant, branchId, moduleId: ipd.id, enabledByIndigo: true },
      });
    }
    await owner.numberSeriesSettings.create({
      data: {
        tenantId: h.tenant,
        series: 'IP_ADMISSION',
        format: IP_NUMBER_FORMAT as unknown as object,
        ...ipResetToStored(IP_RESET_DEFAULT),
      },
    });
    const cast = await kit.cast(h);
    const desk = [
      'ipd.admissions.read',
      'ipd.admissions.create',
      'ipd.beds.allot',
      'ipd.charges.read',
      'ipd.charges.write',
    ];
    const person = async (name: string, branch: string, permissions: string[]) =>
      kit.person(h, name, [branch], { permissions, scope: 'BRANCH' });
    const reception = await person('recv', h.main, desk);
    const receptionEast = await person('recve', h.east, desk);
    const reader = await person('read', h.main, ['ipd.charges.read']);
    const nurse = await person('nurse', h.main, ['ipd.admissions.read']);
    const doc = await person('doc', h.main, []);
    const doctor = await owner.doctorProfile.create({
      data: { tenantId: h.tenant, userId: doc.id, code: 'DR001', printedName: 'Dr. Prakash Rao' },
    });
    const scope = { tenantId: h.tenant, branchId: h.main };
    const category = async (name: string, ratePaise: number) => {
      const row = await owner.ipdRoomCategory.create({ data: { ...scope, name } });
      await owner.ipdRoomRate.create({
        data: {
          ...scope,
          categoryId: row.id,
          ratePaise,
          effectiveFrom: new Date('2026-01-01'),
          createdBy: reception.id,
        },
      });
      return row.id;
    };
    const general = await category('General', GENERAL);
    const deluxe = await category('Deluxe', DELUXE);
    const beds: string[] = [];
    for (const [name, categoryId] of [
      ['G1', general],
      ['G2', general],
      ['D1', deluxe],
    ] as const) {
      const ward = await owner.ipdWard.create({
        data: { ...scope, categoryId, name, gender: 'ANYONE' },
      });
      const bed = await owner.ipdBed.create({ data: { ...scope, wardId: ward.id, bedNo: 1 } });
      beds.push(bed.id);
    }
    await owner.ipdDailyFeeRate.create({
      data: {
        ...scope,
        nursingPaise: NURSING,
        dutyDoctorPaise: DUTY,
        effectiveFrom: new Date('2026-01-01'),
      },
    });
    return {
      h,
      admin: cast.admin,
      reception: reception.token(h.main),
      receptionEast: receptionEast.token(h.east),
      reader: reader.token(h.main),
      nurse: nurse.token(h.main),
      userId: reception.id,
      doctorId: doctor.id,
      general,
      deluxe,
      beds,
    };
  }

  /** An admission dated `days` days ago, in bed `bed` or waiting. */
  async function admit(c: Cast, days: number, bed: number | null = 0) {
    seq += 1;
    const patient = await owner.patient.create({
      data: {
        tenantId: c.h.tenant,
        uhid: `UH${seq}-${c.h.code}`.slice(0, 40),
        registeredBranchId: c.h.main,
        name: `Ramesh Kumar ${seq}`,
        gender: 'M',
        createdBy: c.userId,
      },
    });
    const res = await post('admissions', c.reception, {
      patientId: patient.id,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Observation',
      mlc: false,
      insured: false,
      idempotencyKey: key(),
      admittedAt: ago(days),
      ...(bed === null ? {} : { bedId: c.beds[bed] }),
    }).expect(201);
    return res.body as { id: string; ipNumber: string };
  }

  const account = async (c: Cast, id: string) =>
    (await get(`admissions/${id}/account`, c.reception).expect(200)).body;
  const refresh = async (c: Cast, id: string) =>
    (await post(`admissions/${id}/account/refresh`, c.reception).expect(200)).body;
  const charge = (extra: object = {}) => ({
    description: 'Dressing',
    quantity: 2,
    unitPricePaise: 12_550,
    date: '2026-11-23',
    idempotencyKey: key(),
    ...extra,
  });
  const reason = (text = 'Entered wrongly') => ({ reason: text, idempotencyKey: key() });
  const discount = (amountPaise: number) => ({ amountPaise, ...reason('Hardship') });

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  // ------------------------------------------------------------------ daily charges

  it('shows the days not yet added without writing, then adds each finished day once', async () => {
    const c = await hospital('MA');
    const a = await admit(c, 3);
    const before = await account(c, a.id);
    expect(before).toMatchObject({
      postedPaise: 0,
      pendingPaise: 3 * PER_DAY,
      chargesPaise: 3 * PER_DAY,
      balancePaise: 3 * PER_DAY,
      today: '2026-11-24',
      admittedOn: '2026-11-21',
    });
    expect(before.charges).toEqual([]);
    expect(await owner.ipdCharge.count({ where: { admissionId: a.id } })).toBe(0);

    expect(await refresh(c, a.id)).toEqual({ posted: 9, reversed: 0 });
    expect(await refresh(c, a.id)).toEqual({ posted: 0, reversed: 0 });
    const after = await account(c, a.id);
    expect(after).toMatchObject({ postedPaise: 3 * PER_DAY, pendingPaise: 0, pending: [] });
    expect(after.charges.filter((x: { kind: string }) => x.kind === 'ROOM_RENT')).toMatchObject([
      { date: '2026-11-21', description: 'General', amountPaise: GENERAL },
      { date: '2026-11-22' },
      { date: '2026-11-23' },
    ]);
  });

  it('many runs at the same moment add each day once', async () => {
    const c = await hospital('MB');
    const a = await admit(c, 4);
    const runs = await Promise.all(
      Array.from({ length: 6 }, () => post(`admissions/${a.id}/account/refresh`, c.reception)),
    );
    expect(runs.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(runs.reduce((n, r) => n + r.body.posted, 0)).toBe(12);
    expect(await owner.ipdCharge.count({ where: { admissionId: a.id } })).toBe(12);
  });

  it('a move recorded late takes back the old room and adds the new, leaving other charges alone', async () => {
    const c = await hospital('MC');
    const a = await admit(c, 3);
    await refresh(c, a.id);
    await post(`admissions/${a.id}/charges`, c.reception, charge()).expect(201);
    await post(`admissions/${a.id}/transfer`, c.reception, {
      bedId: c.beds[2],
      fromBedId: c.beds[0],
      at: ago(2),
      reason: 'Upgrade',
    }).expect(200);
    const after = await account(c, a.id);
    expect(after.pendingPaise).toBe(0);
    expect(after.postedPaise).toBe(3 * PER_DAY + 2 * (DELUXE - GENERAL) + 25_100);
    const rooms = after.charges.filter((x: { kind: string }) => x.kind === 'ROOM_RENT');
    expect(rooms.filter((x: { reversed: unknown }) => x.reversed)).toHaveLength(2);
    expect(
      rooms
        .filter((x: { reversed: unknown }) => !x.reversed)
        .map((x: { date: string; description: string }) => `${x.date} ${x.description}`),
    ).toEqual(['2026-11-21 General', '2026-11-22 Deluxe', '2026-11-23 Deluxe']);
    expect(
      rooms.find((x: { reversed: { bySystem: boolean } }) => x.reversed).reversed,
    ).toMatchObject({ bySystem: true });
    // moving back and running again posts a further revision, never a second live row
    await post(`admissions/${a.id}/transfer`, c.reception, {
      bedId: c.beds[1],
      fromBedId: c.beds[2],
      reason: 'Back',
    }).expect(200);
    expect(await refresh(c, a.id)).toEqual({ posted: 0, reversed: 0 });
  });

  it('charges no room on a waiting day, and fixes it when a bed is recorded from earlier', async () => {
    const c = await hospital('MD');
    const a = await admit(c, 3, null);
    await refresh(c, a.id);
    expect((await account(c, a.id)).postedPaise).toBe(3 * (NURSING + DUTY));
    await post(`admissions/${a.id}/bed`, c.reception, { bedId: c.beds[0], at: ago(1) }).expect(200);
    expect((await account(c, a.id)).postedPaise).toBe(3 * (NURSING + DUTY) + GENERAL);
  });

  it('a later rate or fee change never alters a day already past', async () => {
    const c = await hospital('ME');
    const a = await admit(c, 2);
    await refresh(c, a.id);
    await post(`categories/${c.general}/rates`, c.admin, {
      ratePaise: 999_900,
      effectiveFrom: '2026-11-24',
    }).expect(201);
    await http()
      .put('/ipd/settings')
      .set(auth(c.admin))
      .send({
        nursingChargePaise: 70_000,
        dutyDoctorChargePaise: DUTY,
        depositIpdPaise: 0,
        depositSurgeryPaise: 0,
        billAlertPaise: 0,
      })
      .expect(200);
    expect(await refresh(c, a.id)).toEqual({ posted: 0, reversed: 0 });
    // the next day, once finished, takes both new amounts
    clock.set(new Date(NOW.getTime() + DAY));
    const added = await refresh(c, a.id);
    const total = (await account(c, a.id)).postedPaise;
    clock.set(NOW);
    expect(added).toEqual({ posted: 3, reversed: 0 });
    expect(total).toBe(2 * PER_DAY + 999_900 + 70_000 + DUTY);
    const fees = await owner.ipdDailyFeeRate.findMany({ where: { tenantId: c.h.tenant } });
    expect(fees).toHaveLength(2);
  });

  it('renaming a category, or changing its first rate the same day, never reposts a past day', async () => {
    const c = await hospital('MR');
    const category = (
      await post('categories', c.admin, { name: 'Private', ratePaise: 300_000 }).expect(201)
    ).body.id as string;
    await post('wards', c.admin, {
      name: 'P1',
      categoryId: category,
      gender: 'ANYONE',
      beds: 1,
    }).expect(201);
    const bed = await owner.ipdBed.findFirstOrThrow({
      where: { tenantId: c.h.tenant, ward: { categoryId: category } },
    });
    c.beds.push(bed.id);
    const a = await admit(c, 2, 3);
    await refresh(c, a.id);
    const total = 2 * (300_000 + NURSING + DUTY);
    expect((await account(c, a.id)).postedPaise).toBe(total);
    await post(`categories/${category}/rates`, c.admin, {
      ratePaise: 900_000,
      effectiveFrom: '2026-11-24',
    }).expect(201);
    await http()
      .put(`/ipd/categories/${category}`)
      .set(auth(c.admin))
      .send({ name: 'Private room' })
      .expect(200);
    const after = await account(c, a.id);
    expect(after).toMatchObject({ postedPaise: total, pendingPaise: 0, pending: [] });
    expect(await refresh(c, a.id)).toEqual({ posted: 0, reversed: 0 });
  });

  it('the first fee a branch ever saves also covers the days not yet added', async () => {
    const c = await hospital('MS');
    const a = await admit(c, 2);
    // a branch that has never saved its amounts
    await owner.$executeRawUnsafe('ALTER TABLE ipd_daily_fee_rates DISABLE TRIGGER USER');
    await owner.ipdDailyFeeRate.deleteMany({ where: { tenantId: c.h.tenant } });
    await owner.$executeRawUnsafe('ALTER TABLE ipd_daily_fee_rates ENABLE TRIGGER USER');
    await refresh(c, a.id);
    expect((await account(c, a.id)).postedPaise).toBe(2 * GENERAL);
    await http()
      .put('/ipd/settings')
      .set(auth(c.admin))
      .send({
        nursingChargePaise: NURSING,
        dutyDoctorChargePaise: 0,
        depositIpdPaise: 0,
        depositSurgeryPaise: 0,
        billAlertPaise: 0,
      })
      .expect(200);
    expect(await refresh(c, a.id)).toEqual({ posted: 2, reversed: 0 });
    expect((await account(c, a.id)).postedPaise).toBe(2 * (GENERAL + NURSING));
  });

  it('a corrected admission time takes back the days now outside, but not past a dated charge', async () => {
    const c = await hospital('MF');
    const a = await admit(c, 3);
    await refresh(c, a.id);
    const file = async () => (await get(`admissions/${a.id}`, c.reception).expect(200)).body;
    const correct = async (days: number) =>
      post(`admissions/${a.id}/admitted-time`, c.admin, {
        version: (await file()).version,
        at: ago(days),
        reason: 'Recorded wrongly',
      });
    await correct(1).then((r) => expect(r.status).toBe(200));
    expect((await account(c, a.id)).postedPaise).toBe(PER_DAY);
    await post(`admissions/${a.id}/charges`, c.reception, charge()).expect(201);
    const refused = await correct(0);
    expect([refused.status, refused.body.reason]).toEqual([400, 'CHARGES_BEFORE_TIME']);
  });

  // ------------------------------------------------------------------ other charges

  it('adds another charge once, within the stay, in whole paise', async () => {
    const c = await hospital('MG');
    const a = await admit(c, 2);
    const path = `admissions/${a.id}/charges`;
    for (const bad of [
      { quantity: 0 },
      { quantity: 1.5 },
      { quantity: 1001 },
      { unitPricePaise: 10.5 },
      { unitPricePaise: -1 },
      { unitPricePaise: 1_000_000_000, quantity: 2 },
      { description: '  ' },
      { date: '2026-11-25' },
      { date: '2026-11-21' },
      { date: '2026-02-30' },
      { kind: 'ROOM_RENT' },
    ]) {
      await post(path, c.reception, charge(bad)).expect(400);
    }
    const once = charge();
    const first = await post(path, c.reception, once).expect(201);
    const second = await post(path, c.reception, once).expect(201);
    expect(second.body.id).toBe(first.body.id);
    // a retry with anything edited is never taken for the one already saved
    for (const edited of [
      { quantity: 3 },
      { quantity: 1, unitPricePaise: 25_100 },
      { description: 'Oxygen' },
      { date: '2026-11-22' },
    ]) {
      const reused = await post(path, c.reception, { ...once, ...edited }).expect(409);
      expect(reused.body.reason).toBe('REQUEST_KEY_REUSED');
    }
    const flat = discount(100);
    await post(`admissions/${a.id}/discounts`, c.admin, flat).expect(201);
    await post(`admissions/${a.id}/discounts`, c.admin, { ...flat, reason: 'Other' }).expect(409);
    const other = await admit(c, 2, 1);
    await post(`admissions/${other.id}/charges`, c.reception, once).expect(409);
    const same = charge();
    const both = await Promise.all([post(path, c.reception, same), post(path, c.reception, same)]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    // the discount also added the two finished days
    expect((await account(c, a.id)).postedPaise).toBe(2 * PER_DAY + 2 * 25_100);
  });

  it('only an approver takes a hand-entered charge back, once, and never a daily one', async () => {
    const c = await hospital('MH');
    const a = await admit(c, 1);
    await refresh(c, a.id);
    const made = await post(`admissions/${a.id}/charges`, c.reception, charge()).expect(201);
    const path = `charges/${made.body.id}/reverse`;
    await post(path, c.reception, reason()).expect(403);
    await post(path, c.admin, { idempotencyKey: key() }).expect(400);
    const once = reason();
    const first = await post(path, c.admin, once).expect(200);
    expect((await post(path, c.admin, once).expect(200)).body.id).toBe(first.body.id);
    const again = await post(path, c.admin, reason()).expect(409);
    expect(again.body.reason).toBe('ALREADY_REVERSED');
    const daily = await owner.ipdCharge.findFirstOrThrow({
      where: { admissionId: a.id, source: 'DAILY' },
    });
    const refused = await post(`charges/${daily.id}/reverse`, c.admin, reason()).expect(409);
    expect(refused.body.reason).toBe('DAILY_CHARGE');
    expect((await account(c, a.id)).postedPaise).toBe(PER_DAY);
  });

  // ------------------------------------------------------------------ discounts

  it('never lets discounts pass the charges, whichever side changes', async () => {
    const c = await hospital('MI');
    const a = await admit(c, 1);
    const path = `admissions/${a.id}/discounts`;
    await post(path, c.reception, discount(100)).expect(403);
    const over = await post(path, c.admin, discount(PER_DAY + 1)).expect(409);
    expect(over.body.reason).toBe('DISCOUNT_ABOVE_CHARGES');
    // judged against the finished days, which the request itself adds
    const manual = await post(`admissions/${a.id}/charges`, c.reception, charge()).expect(201);
    const all = discount(PER_DAY + 25_100);
    const given = await post(path, c.admin, all).expect(201);
    expect((await post(path, c.admin, all).expect(201)).body.id).toBe(given.body.id);
    expect((await account(c, a.id)).balancePaise).toBe(0);
    const blocked = await post(`charges/${manual.body.id}/reverse`, c.admin, reason()).expect(409);
    expect(blocked.body.reason).toBe('DISCOUNT_ABOVE_CHARGES');
    await post(`discounts/${given.body.id}/reverse`, c.admin, reason()).expect(200);
    await post(`discounts/${given.body.id}/reverse`, c.admin, reason()).expect(409);
    await post(`charges/${manual.body.id}/reverse`, c.admin, reason()).expect(200);
    expect((await account(c, a.id)).balancePaise).toBe(PER_DAY);
  });

  it('two discounts at the same moment cannot both fit where only one does', async () => {
    const c = await hospital('MJ');
    const a = await admit(c, 1);
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        post(`admissions/${a.id}/discounts`, c.admin, discount(PER_DAY)),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect((await account(c, a.id)).discountPaise).toBe(PER_DAY);
  });

  it('a discount and a charge reversal at the same moment never leave discounts above charges', async () => {
    const c = await hospital('MU');
    const a = await admit(c, 1);
    for (let round = 0; round < 3; round += 1) {
      const manual = await post(`admissions/${a.id}/charges`, c.reception, charge()).expect(201);
      // everything that could be discounted while the hand-entered charge stands
      const [given, reversed] = await Promise.all([
        post(`admissions/${a.id}/discounts`, c.admin, discount(PER_DAY + 25_100)),
        post(`charges/${manual.body.id}/reverse`, c.admin, reason()),
      ]);
      expect([given, reversed].filter((r) => r.status < 300)).toHaveLength(1);
      expect([given, reversed].find((r) => r.status === 409)?.body.reason).toBe(
        'DISCOUNT_ABOVE_CHARGES',
      );
      expect((await account(c, a.id)).discountAboveCharges).toBe(false);
      if (given.status === 201) {
        await post(`discounts/${given.body.id}/reverse`, c.admin, reason()).expect(200);
        await post(`charges/${manual.body.id}/reverse`, c.admin, reason()).expect(200);
      }
    }
  });

  it('when a repost leaves the discounts too high, only taking a discount back is allowed', async () => {
    const c = await hospital('MK');
    const a = await admit(c, 2, 2);
    await refresh(c, a.id);
    const given = await post(
      `admissions/${a.id}/discounts`,
      c.admin,
      discount(2 * (DELUXE + NURSING + DUTY)),
    ).expect(201);
    await post(`admissions/${a.id}/transfer`, c.reception, {
      bedId: c.beds[0],
      fromBedId: c.beds[2],
      at: ago(2),
      reason: 'Cheaper room',
    }).expect(200);
    expect((await account(c, a.id)).discountAboveCharges).toBe(true);
    for (const res of [
      await post(`admissions/${a.id}/charges`, c.reception, charge()),
      await post(`admissions/${a.id}/discounts`, c.admin, discount(1)),
    ]) {
      expect([res.status, res.body.reason]).toEqual([409, 'DISCOUNT_ABOVE_CHARGES']);
    }
    await post(`discounts/${given.body.id}/reverse`, c.admin, reason()).expect(200);
    expect((await account(c, a.id)).discountAboveCharges).toBe(false);
  });

  // ------------------------------------------------------------------ cancel

  it('a cancel takes the daily charges back; a discount or another charge stops it', async () => {
    const c = await hospital('ML');
    const a = await admit(c, 2);
    await refresh(c, a.id);
    const manual = await post(`admissions/${a.id}/charges`, c.reception, charge()).expect(201);
    const given = await post(`admissions/${a.id}/discounts`, c.admin, discount(100)).expect(201);
    const cancel = () => post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Wrong patient' });
    expect((await cancel()).body.reason).toBe('HAS_DISCOUNT');
    // the log line of the refusal keeps why, in codes, so it can be said in words
    const refused = await owner.auditLog.findFirstOrThrow({
      where: { action: 'POST /ipd/admissions/:id/cancel', entityId: a.id },
    });
    expect(refused).toMatchObject({ result: 'FAILURE', statusCode: 409 });
    expect(refused.metadata).toEqual({
      method: 'POST',
      route: '/ipd/admissions/:id/cancel',
      errorCode: 'IPD_CONFLICT',
      reason: 'HAS_DISCOUNT',
    });
    await post(`discounts/${given.body.id}/reverse`, c.admin, reason()).expect(200);
    expect((await cancel()).body.reason).toBe('HAS_CHARGES');
    // nothing was half done by the refusals
    expect((await account(c, a.id)).postedPaise).toBe(2 * PER_DAY + 25_100);
    await post(`charges/${manual.body.id}/reverse`, c.admin, reason()).expect(200);
    expect((await cancel()).status).toBe(200);

    const after = await account(c, a.id);
    expect(after).toMatchObject({ open: false, postedPaise: 0, pendingPaise: 0, balancePaise: 0 });
    for (const res of [
      await post(`admissions/${a.id}/account/refresh`, c.reception),
      await post(`admissions/${a.id}/charges`, c.reception, charge()),
      await post(`admissions/${a.id}/discounts`, c.admin, discount(1)),
    ]) {
      expect([res.status, res.body.reason]).toEqual([409, 'ADMISSION_CANCELLED']);
    }
  });

  it('a charge and a cancel at the same moment never leave a charge on a cancelled admission', async () => {
    const c = await hospital('MM');
    for (let round = 0; round < 3; round += 1) {
      const a = await admit(c, 1, null);
      const [added, cancelled] = await Promise.all([
        post(`admissions/${a.id}/charges`, c.reception, charge()),
        post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Wrong patient' }),
      ]);
      const status = (await owner.ipdAdmission.findFirstOrThrow({ where: { id: a.id } })).status;
      if (added.status === 201) {
        expect([cancelled.status, status]).toEqual([409, 'ADMITTED']);
      } else {
        expect([added.status, cancelled.status, status]).toEqual([409, 200, 'CANCELLED']);
      }
    }
  });

  // ------------------------------------------------------------------ who may, and the database

  it('refuses without the right code, and hides another branch and hospital', async () => {
    const c = await hospital('MN');
    const a = await admit(c, 1);
    await get(`admissions/${a.id}/account`, c.nurse).expect(403);
    await get(`admissions/${a.id}/account`, c.reader).expect(200);
    await http().get(`/ipd/admissions/${a.id}/account`).expect(401);
    for (const token of [c.reader, c.nurse]) {
      await post(`admissions/${a.id}/account/refresh`, token).expect(403);
      await post(`admissions/${a.id}/charges`, token, charge()).expect(403);
      await post(`admissions/${a.id}/discounts`, token, discount(1)).expect(403);
    }
    const made = await post(`admissions/${a.id}/charges`, c.reception, charge()).expect(201);
    const other = await hospital('MO');
    for (const token of [c.receptionEast, other.reception]) {
      await get(`admissions/${a.id}/account`, token).expect(404);
      await post(`admissions/${a.id}/account/refresh`, token).expect(404);
      await post(`admissions/${a.id}/charges`, token, charge()).expect(404);
    }
    await post(`admissions/${a.id}/discounts`, other.admin, discount(1)).expect(404);
    await post(`charges/${made.body.id}/reverse`, other.admin, reason()).expect(404);
  });

  it('the database keeps money rows as they were written, for the owner login too', async () => {
    const c = await hospital('MP');
    const a = await admit(c, 1);
    await refresh(c, a.id);
    await post(`admissions/${a.id}/discounts`, c.admin, discount(100)).expect(201);
    const row = await owner.ipdCharge.findFirstOrThrow({ where: { admissionId: a.id } });
    const given = await owner.ipdDiscount.findFirstOrThrow({ where: { admissionId: a.id } });
    await expect(
      owner.ipdCharge.update({ where: { id: row.id }, data: { amountPaise: 1 } }),
    ).rejects.toThrow(/append-only/);
    await expect(owner.ipdCharge.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    await expect(owner.ipdDiscount.delete({ where: { id: given.id } })).rejects.toThrow(
      /append-only/,
    );
    const { id, ...copy } = row;
    const reversal = { ...copy, entryType: 'REVERSAL' as const, reversesId: id };
    // a person's reversal of a daily charge, a part reversal and a wrong total are all refused
    await expect(owner.ipdCharge.create({ data: reversal })).rejects.toThrow(/system_chk/);
    await expect(
      owner.ipdCharge.create({
        data: {
          ...reversal,
          reversedBySystem: true,
          unitPricePaise: 1,
          amountPaise: 1,
        },
      }),
    ).rejects.toThrow(/takes back one charge/);
    await expect(
      owner.ipdCharge.create({ data: { ...copy, revision: 2, amountPaise: row.amountPaise + 1 } }),
    ).rejects.toThrow(/amount_chk/);
    // the same day cannot be posted twice
    await expect(owner.ipdCharge.create({ data: copy })).rejects.toThrow(/Unique constraint/);
  });

  it('logs who did what with the IP number only, never an amount or a reason', async () => {
    const c = await hospital('MQ');
    const a = await admit(c, 1);
    await refresh(c, a.id);
    const made = await post(`admissions/${a.id}/charges`, c.reception, charge()).expect(201);
    await post(`charges/${made.body.id}/reverse`, c.admin, reason('Secret words')).expect(200);
    await account(c, a.id);
    const rows = await owner.auditLog.findMany({
      where: { tenantId: c.h.tenant, action: { startsWith: 'IPD_' } },
    });
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'IPD_CHARGE_POST',
        'IPD_CHARGE_CREATE',
        'IPD_CHARGE_REVERSE',
        'IPD_ACCOUNT_VIEW',
      ]),
    );
    const text = JSON.stringify(rows.map((r) => [r.entityLabel, r.metadata]));
    expect(text).not.toMatch(/Secret|Dressing|12550|25100|180000/);
  });
});
