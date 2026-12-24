import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma, createPgClient } from '../../database/db-test.util';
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

  /** A discount written past the service: an account already above its charges, as old data could be. */
  async function discountByHand(c: Cast, admissionId: string, amountPaise: number) {
    return owner.ipdDiscount.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        admissionId,
        entryType: 'DISCOUNT',
        amountPaise,
        reason: 'Hardship',
        idempotencyKey: key(),
        approvedBy: c.userId,
        createdAt: NOW,
      },
    });
  }

  it('while the discounts are too high, only taking a discount back is allowed', async () => {
    const c = await hospital('MK');
    const a = await admit(c, 2, 2);
    await refresh(c, a.id);
    const given = await discountByHand(c, a.id, 10 * PER_DAY);
    expect((await account(c, a.id)).discountAboveCharges).toBe(true);
    for (const res of [
      await post(`admissions/${a.id}/charges`, c.reception, charge()),
      await post(`admissions/${a.id}/discounts`, c.admin, discount(1)),
    ]) {
      expect([res.status, res.body.reason]).toEqual([409, 'DISCOUNT_ABOVE_CHARGES']);
    }
    await post(`discounts/${given.id}/reverse`, c.admin, reason()).expect(200);
    expect((await account(c, a.id)).discountAboveCharges).toBe(false);
  });

  // ------------------------------------------------------------------ changes of the stay that are refused

  const fileOf = async (c: Cast, id: string) =>
    (await get(`admissions/${id}`, c.reception).expect(200)).body;
  const correct = async (c: Cast, id: string, at: string) =>
    post(`admissions/${id}/admitted-time`, c.admin, {
      version: (await fileOf(c, id)).version,
      at,
      reason: 'Recorded wrongly',
    });
  const move = (c: Cast, id: string, from: number, to: number, at?: string) =>
    post(`admissions/${id}/transfer`, c.reception, {
      bedId: c.beds[to],
      fromBedId: c.beds[from],
      reason: 'Other room',
      ...(at ? { at } : {}),
    });
  const cleanBeds = (c: Cast) =>
    owner.ipdBed.updateMany({ where: { tenantId: c.h.tenant }, data: { cleaningSince: null } });
  /** Everything a correction or a move writes, to show a refusal left none of it. */
  const snapshot = async (c: Cast, admissionId: string) => ({
    admission: await owner.ipdAdmission.findUniqueOrThrow({
      where: { id: admissionId },
      select: { correctedAdmittedAt: true, detailsVersion: true, updatedAt: true },
    }),
    changes: await owner.ipdAdmissionChange.count({ where: { admissionId } }),
    beds: await owner.ipdBedAssignment.findMany({
      where: { admissionId },
      orderBy: { fromAt: 'asc' },
      select: { bedId: true, fromAt: true, toAt: true },
    }),
    cleaning: await owner.ipdBed.count({
      where: { tenantId: c.h.tenant, cleaningSince: { not: null } },
    }),
    charges: await owner.ipdCharge.count({ where: { admissionId } }),
    // the feature's own lines; the activity log also notes a refused request, which is right
    audit: await owner.auditLog.count({ where: { entityId: admissionId, source: 'EXPLICIT' } }),
  });

  /** A patient who had bed G1 from six days ago until `left`, then one who is in it from now. */
  async function twoInOneBed(label: string, left = ago(3)) {
    const c = await hospital(label);
    const before = await admit(c, 6, 0);
    await move(c, before.id, 0, 1, left).expect(200);
    await cleanBeds(c);
    const after = await admit(c, 0, 0);
    return { c, before, after };
  }

  it('refuses an earlier time that would charge a bed another patient had', async () => {
    const { c, after } = await twoInOneBed('NA');
    const kept = await snapshot(c, after.id);
    // one minute into the other stay is already too much
    const at = new Date(Date.parse(ago(3)) - 60_000).toISOString();
    for (const time of [ago(4), at]) {
      const refused = await correct(c, after.id, time);
      expect([refused.status, refused.body.reason]).toEqual([409, 'BED_NOT_FREE_THEN']);
    }
    expect(await snapshot(c, after.id)).toEqual(kept);
    // leaving at exactly that time is fine
    await correct(c, after.id, ago(3)).then((r) => expect(r.status).toBe(200));
    expect((await account(c, after.id)).postedPaise).toBe(3 * PER_DAY);
  });

  it('reads a time typed in the minute the other patient left as that moment', async () => {
    const left = new Date(Date.parse(ago(3)) + 30_000).toISOString();
    const { c, after } = await twoInOneBed('NB', left);
    await correct(c, after.id, ago(3)).then((r) => expect(r.status).toBe(200));
    expect((await fileOf(c, after.id)).admittedAt).toBe(left);
  });

  it('does not count a cancelled admission as having had the bed', async () => {
    const c = await hospital('NC');
    const wrong = await admit(c, 6, 0);
    await post(`admissions/${wrong.id}/cancel`, c.admin, { reason: 'Wrong patient' }).expect(200);
    await cleanBeds(c);
    const after = await admit(c, 0, 0);
    await correct(c, after.id, ago(4)).then((r) => expect(r.status).toBe(200));
  });

  it('checks the first bed also after a move, and not at all for someone who waited', async () => {
    const { c, after } = await twoInOneBed('ND');
    const waiting = await admit(c, 0, null);
    await move(c, after.id, 0, 2).expect(200);
    await cleanBeds(c);
    const refused = await correct(c, after.id, ago(4));
    expect([refused.status, refused.body.reason]).toEqual([409, 'BED_NOT_FREE_THEN']);
    // the waiting patient is given the same bed later: no day before it is charged to it
    clock.set(new Date(NOW.getTime() + 7_200_000));
    await post(`admissions/${waiting.id}/bed`, c.reception, { bedId: c.beds[0] }).expect(200);
    const earlier = await correct(c, waiting.id, ago(4));
    clock.set(NOW);
    expect(earlier.status).toBe(200);
    const rent = await owner.ipdCharge.count({
      where: { admissionId: waiting.id, kind: 'ROOM_RENT' },
    });
    expect(rent).toBe(0);
  });

  it('refuses a late first bed that would take on corrected days another patient had it', async () => {
    const c = await hospital('NK');
    const before = await admit(c, 6, 0);
    await move(c, before.id, 0, 1, ago(3)).expect(200);
    await cleanBeds(c);
    const waiting = await admit(c, 0, null);
    await correct(c, waiting.id, ago(4)).then((r) => expect(r.status).toBe(200));
    const give = (bed: number) =>
      post(`admissions/${waiting.id}/bed`, c.reception, { bedId: c.beds[bed], at: ago(0) });
    // dated at the recorded time, the bed would carry the four days before it
    const refused = await give(0);
    expect([refused.status, refused.body.reason]).toEqual([409, 'BED_NOT_FREE_THEN']);
    expect(await owner.ipdBedAssignment.count({ where: { admissionId: waiting.id } })).toBe(0);
    // a bed nobody had then
    await give(2).then((r) => expect(r.status).toBe(200));
  });

  it('still allows a correction when someone else had the first bed only after this patient', async () => {
    const c = await hospital('NL');
    const first = await admit(c, 3, 2);
    await move(c, first.id, 2, 0, ago(2)).expect(200);
    await cleanBeds(c);
    await admit(c, 0, 2);
    await correct(c, first.id, ago(4)).then((r) => expect(r.status).toBe(200));
    // the added day is the first bed's room
    expect((await account(c, first.id)).postedPaise).toBe(
      2 * (DELUXE + NURSING + DUTY) + 2 * PER_DAY,
    );
  });

  /** A patient straight into bed G1 and moved out at that very instant, so their stay there has no length. */
  async function leftAtOnce(c: Cast) {
    const gone = await admit(c, 0, 0);
    await move(c, gone.id, 0, 1, ago(0)).expect(200);
    await cleanBeds(c);
    return gone;
  }

  it('does not let a second patient take a bed for the same earlier days from the same instant', async () => {
    const c = await hospital('NM');
    const gone = await admit(c, 0, 0);
    await correct(c, gone.id, ago(3)).then((r) => expect(r.status).toBe(200));
    await move(c, gone.id, 0, 1, ago(0)).expect(200);
    await cleanBeds(c);
    // someone who waited, corrected earlier, then given that bed at the recorded time
    const waiting = await admit(c, 0, null);
    await correct(c, waiting.id, ago(3)).then((r) => expect(r.status).toBe(200));
    const given = await post(`admissions/${waiting.id}/bed`, c.reception, {
      bedId: c.beds[0],
      at: ago(0),
    });
    expect([given.status, given.body.reason]).toEqual([409, 'BED_NOT_FREE_THEN']);
    // someone straight into it, then corrected
    const next = await admit(c, 0, 0);
    const refused = await correct(c, next.id, ago(3));
    expect([refused.status, refused.body.reason]).toEqual([409, 'BED_NOT_FREE_THEN']);
  });

  it('gives the earlier days of a bed to only one of two stays that start at the same instant', async () => {
    const c = await hospital('NN');
    const gone = await leftAtOnce(c);
    const next = await admit(c, 0, 0);
    // the stay of no length had no earlier days there, so this one may have them
    await correct(c, next.id, ago(3)).then((r) => expect(r.status).toBe(200));
    const refused = await correct(c, gone.id, ago(3));
    expect([refused.status, refused.body.reason]).toEqual([409, 'BED_NOT_FREE_THEN']);
  });

  it('lets the patient who left at once be corrected while the next one has no earlier days', async () => {
    const c = await hospital('NO');
    const gone = await leftAtOnce(c);
    await admit(c, 0, 0);
    await correct(c, gone.id, ago(3)).then((r) => expect(r.status).toBe(200));
  });

  it('judges two corrections of stays that start at the same instant one after the other', async () => {
    const c = await hospital('NP');
    const gone = await leftAtOnce(c);
    const next = await admit(c, 0, 0);
    const db = createPgClient('owner');
    await db.connect();
    try {
      // the other correction, saved but not yet committed: it holds the bed row
      await db.query('BEGIN');
      await db.query('UPDATE ipd_beds SET updated_at = now() WHERE id = $1', [c.beds[0]]);
      await db.query('UPDATE ipd_admissions SET corrected_admitted_at = $1 WHERE id = $2', [
        ago(3),
        gone.id,
      ]);
      const outcome = correct(c, next.id, ago(3)).then((r) => `${r.status} ${r.body.reason}`);
      const soFar = await Promise.race([
        outcome,
        new Promise<string>((done) => setTimeout(() => done('waiting'), 1_000)),
      ]);
      await db.query('COMMIT');
      expect(soFar).toBe('waiting');
      expect(await outcome).toBe('409 BED_NOT_FREE_THEN');
    } finally {
      await db.end();
    }
  });

  it('refuses a later time that would leave the discounts above the charges, changing nothing', async () => {
    const c = await hospital('NE');
    const a = await admit(c, 3);
    await refresh(c, a.id);
    await post(`admissions/${a.id}/discounts`, c.admin, discount(2 * PER_DAY)).expect(201);
    const kept = await snapshot(c, a.id);
    const refused = await correct(c, a.id, ago(1));
    expect([refused.status, refused.body.reason]).toEqual([409, 'DISCOUNT_ABOVE_CHARGES']);
    expect(await snapshot(c, a.id)).toEqual(kept);
    expect((await account(c, a.id)).postedPaise).toBe(3 * PER_DAY);
    // two days still cover the discount
    await correct(c, a.id, ago(2)).then((r) => expect(r.status).toBe(200));
    expect(await account(c, a.id)).toMatchObject({
      postedPaise: 2 * PER_DAY,
      discountAboveCharges: false,
    });
  });

  it('lets a correction partly repair an account already above, but not make it worse', async () => {
    const c = await hospital('NF');
    const a = await admit(c, 2);
    await refresh(c, a.id);
    await discountByHand(c, a.id, 10 * PER_DAY);
    const refused = await correct(c, a.id, ago(1));
    expect([refused.status, refused.body.reason]).toEqual([409, 'DISCOUNT_ABOVE_CHARGES']);
    await correct(c, a.id, ago(4)).then((r) => expect(r.status).toBe(200));
    expect(await account(c, a.id)).toMatchObject({
      postedPaise: 4 * PER_DAY,
      discountAboveCharges: true,
    });
  });

  it('refuses a move recorded late to a cheaper room that does the same, changing nothing', async () => {
    const c = await hospital('NG');
    const a = await admit(c, 2, 2);
    await refresh(c, a.id);
    await post(
      `admissions/${a.id}/discounts`,
      c.admin,
      discount(2 * (DELUXE + NURSING + DUTY)),
    ).expect(201);
    const kept = await snapshot(c, a.id);
    const refused = await move(c, a.id, 2, 0, ago(2));
    expect([refused.status, refused.body.reason]).toEqual([409, 'DISCOUNT_ABOVE_CHARGES']);
    expect(await snapshot(c, a.id)).toEqual(kept);
    expect((await account(c, a.id)).discountAboveCharges).toBe(false);
    // the same move from now takes no past day away
    await move(c, a.id, 2, 0).expect(200);
    expect((await account(c, a.id)).postedPaise).toBe(2 * (DELUXE + NURSING + DUTY));
  });

  /**
   * Runs `request` while a discount of another request is saved but not yet committed: the change of the stay
   * must wait for it and then judge the account with it.
   */
  async function duringADiscount(
    c: Cast,
    admissionId: string,
    amountPaise: number,
    request: () => PromiseLike<{ status: number; body: { reason?: string } }>,
  ) {
    const db = createPgClient('owner');
    await db.connect();
    try {
      await db.query('BEGIN');
      await db.query('UPDATE ipd_admissions SET updated_at = now() WHERE id = $1', [admissionId]);
      await db.query(
        `INSERT INTO ipd_discounts (id, tenant_id, branch_id, admission_id, entry_type, amount_paise, reason,
           idempotency_key, approved_by, created_at)
         VALUES ($1, $2, $3, $4, 'DISCOUNT', $5, 'Hardship', $1, $6, $7)`,
        [key(), c.h.tenant, c.h.main, admissionId, amountPaise, c.userId, NOW],
      );
      const answer = Promise.resolve(request());
      const waited = await Promise.race([
        answer.then(() => false),
        new Promise<boolean>((done) => setTimeout(() => done(true), 700)),
      ]);
      await db.query('COMMIT');
      expect(waited).toBe(true);
      return await answer;
    } finally {
      await db.end();
    }
  }

  it('a correction waits for a discount being saved at the same moment, and then refuses', async () => {
    const c = await hospital('NH');
    const a = await admit(c, 3);
    await refresh(c, a.id);
    const version = (await fileOf(c, a.id)).version;
    const res = await duringADiscount(c, a.id, 2 * PER_DAY, () =>
      post(`admissions/${a.id}/admitted-time`, c.admin, {
        version,
        at: ago(1),
        reason: 'Recorded wrongly',
      }),
    );
    expect([res.status, res.body.reason]).toEqual([409, 'DISCOUNT_ABOVE_CHARGES']);
    expect((await account(c, a.id)).postedPaise).toBe(3 * PER_DAY);
  });

  it('a late move waits for a discount being saved at the same moment, and then refuses', async () => {
    const c = await hospital('NI');
    const a = await admit(c, 2, 2);
    await refresh(c, a.id);
    const res = await duringADiscount(c, a.id, 2 * (DELUXE + NURSING + DUTY), () =>
      move(c, a.id, 2, 0, ago(2)),
    );
    expect([res.status, res.body.reason]).toEqual([409, 'DISCOUNT_ABOVE_CHARGES']);
    expect(await owner.ipdBedAssignment.count({ where: { admissionId: a.id } })).toBe(1);
  });

  it('a discount and a correction sent together never leave discounts above charges', async () => {
    const c = await hospital('NJ');
    const a = await admit(c, 3);
    await refresh(c, a.id);
    const version = (await fileOf(c, a.id)).version;
    const [given, corrected] = await Promise.all([
      post(`admissions/${a.id}/discounts`, c.admin, discount(2 * PER_DAY)),
      post(`admissions/${a.id}/admitted-time`, c.admin, {
        version,
        at: ago(1),
        reason: 'Recorded wrongly',
      }),
    ]);
    expect([given, corrected].filter((r) => r.status < 300)).toHaveLength(1);
    expect([given, corrected].find((r) => r.status === 409)?.body.reason).toBe(
      'DISCOUNT_ABOVE_CHARGES',
    );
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
