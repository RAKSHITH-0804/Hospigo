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
  receptionEast: string;
  nurse: string;
  doctor: string;
  nobody: string;
  userId: string;
  doctorId: string;
  categoryId: string;
  /** Ward names to bed ids: Open (anyone, 3 beds), Men (male only), Women (female only). */
  beds: Record<'open' | 'men' | 'women', string[]>;
  wards: Record<'open' | 'men' | 'women', string>;
};

// 24 Nov 2026, 10:00 in Asia/Kolkata
const NOW = new Date('2026-11-24T04:30:00Z');

describe('IPD admissions, beds and transfers (hospigo_test)', () => {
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
      'ipd.board.read',
      'ipd.admissions.read',
      'ipd.admissions.create',
      'ipd.beds.allot',
    ];
    const reception = await kit.person(h, 'recv', [h.main], {
      permissions: desk,
      scope: 'BRANCH',
    });
    const receptionEast = await kit.person(h, 'recve', [h.east], {
      permissions: desk,
      scope: 'BRANCH',
    });
    const nurse = await kit.person(h, 'nurse', [h.main], {
      permissions: ['ipd.board.read', 'ipd.admissions.read'],
      scope: 'BRANCH',
    });
    const doc = await kit.person(h, 'doc', [h.main], {
      permissions: ['ipd.admissions.read'],
      scope: 'BRANCH',
    });
    const doctor = await owner.doctorProfile.create({
      data: { tenantId: h.tenant, userId: doc.id, code: 'DR001', printedName: 'Dr. Prakash Rao' },
    });
    const scope = { tenantId: h.tenant, branchId: h.main };
    const category = await owner.ipdRoomCategory.create({ data: { ...scope, name: 'General' } });
    const beds = { open: [], men: [], women: [] } as Cast['beds'];
    const wards = {} as Cast['wards'];
    for (const [key, name, gender, count] of [
      ['open', 'Open ward', 'ANYONE', 3],
      ['men', 'Men ward', 'MALE_ONLY', 2],
      ['women', 'Women ward', 'FEMALE_ONLY', 2],
    ] as const) {
      const ward = await owner.ipdWard.create({
        data: { ...scope, categoryId: category.id, name, gender },
      });
      wards[key] = ward.id;
      for (let bedNo = 1; bedNo <= count; bedNo += 1) {
        const bed = await owner.ipdBed.create({ data: { ...scope, wardId: ward.id, bedNo } });
        beds[key].push(bed.id);
      }
    }
    return {
      h,
      admin: cast.admin,
      reception: reception.token(h.main),
      receptionEast: receptionEast.token(h.east),
      nurse: nurse.token(h.main),
      doctor: doc.token(h.main),
      nobody: cast.nobody,
      userId: reception.id,
      doctorId: doctor.id,
      categoryId: category.id,
      beds,
      wards,
    };
  }

  async function patient(c: Cast, gender: 'M' | 'F' | 'O' | null = 'M', name?: string) {
    seq += 1;
    const row = await owner.patient.create({
      data: {
        tenantId: c.h.tenant,
        uhid: `UH${seq}-${c.h.code}`.slice(0, 40),
        registeredBranchId: c.h.main,
        name: name ?? `Ramesh Kumar ${seq}`,
        gender,
        dateOfBirth: new Date('1968-05-01T00:00:00.000Z'),
        createdBy: c.userId,
      },
    });
    return row.id;
  }

  const body = (c: Cast, patientId: string, extra: object = {}) => {
    seq += 1;
    return {
      patientId,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Fever for observation',
      mlc: false,
      insured: false,
      idempotencyKey: `key-${seq}-${Date.now()}`,
      ...extra,
    };
  };

  const admit = async (c: Cast, patientId: string, bedId: string | null, extra: object = {}) =>
    (
      await post(
        'admissions',
        c.reception,
        body(c, patientId, { ...(bedId ? { bedId } : {}), ...extra }),
      ).expect(201)
    ).body as { id: string; ipNumber: string };

  const boardBed = async (c: Cast, bedId: string) => {
    const board = (await get('bed-board', c.reception).expect(200)).body;
    return board.wards
      .flatMap((w: { beds: unknown[] }) => w.beds)
      .find((b: { id: string }) => b.id === bedId) as {
      status: string;
      occupant: { name: string; ipNumber: string } | null;
    };
  };

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  // ------------------------------------------------------------------ who may

  it('reception admits and allots; nurses and doctors only read; others get nothing', async () => {
    const c = await hospital('AP');
    const patientId = await patient(c);
    for (const token of [c.nurse, c.doctor, c.nobody]) {
      await post('admissions', token, body(c, patientId)).expect(403);
    }
    const a = await admit(c, patientId, null);
    for (const token of [c.nurse, c.doctor, c.nobody]) {
      await post(`admissions/${a.id}/bed`, token, { bedId: c.beds.open[0] }).expect(403);
      await post(`admissions/${a.id}/transfer`, token, {}).expect(403);
      await post(`beds/${c.beds.open[0]}/cleaned`, token).expect(403);
    }
    await get('admissions', c.nurse).expect(200);
    await get(`admissions/${a.id}`, c.doctor).expect(200);
    await get('admissions', c.nobody).expect(403);
    await get('dashboard', c.doctor).expect(403);
    await http().get('/ipd/admissions').expect(401);
    // creating without the bed permission: only the waiting list is open to them
    const clerk = await kit.person(c.h, 'clerk', [c.h.main], {
      permissions: ['ipd.admissions.create'],
      scope: 'BRANCH',
    });
    const other = await patient(c);
    await post(
      'admissions',
      clerk.token(c.h.main),
      body(c, other, { bedId: c.beds.open[0] }),
    ).expect(403);
    await post('admissions', clerk.token(c.h.main), body(c, other)).expect(201);
  });

  // ------------------------------------------------------------------ admission

  it('gives an IP number at confirm, never twice, and one active admission per patient', async () => {
    const c = await hospital('AN');
    const first = await patient(c);
    const a = await admit(c, first, c.beds.open[0]!);
    expect(a.ipNumber).toBe('2026/0001');
    expect((await admit(c, await patient(c), null)).ipNumber).toBe('2026/0002');
    const again = await post('admissions', c.reception, body(c, first)).expect(409);
    expect(again.body.reason).toBe('PATIENT_ALREADY_ADMITTED');
    // a refused admission uses no number
    expect((await admit(c, await patient(c), null)).ipNumber).toBe('2026/0003');
    // after discharge (a later step) the same patient gets a new admission and a new number
    await owner.ipdBedAssignment.updateMany({
      where: { admissionId: a.id },
      data: { toAt: NOW, endedBy: c.userId },
    });
    await owner.ipdAdmission.update({ where: { id: a.id }, data: { status: 'DISCHARGED' } });
    expect((await admit(c, first, null)).ipNumber).toBe('2026/0004');
  });

  it('a repeated request is one admission; its key cannot be used for another patient', async () => {
    const c = await hospital('AK');
    const patientId = await patient(c);
    const request1 = body(c, patientId, { bedId: c.beds.open[0] });
    const both = await Promise.all([
      post('admissions', c.reception, request1),
      post('admissions', c.reception, request1),
    ]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    expect(both[0]!.body).toEqual(both[1]!.body);
    expect(await owner.ipdAdmission.count({ where: { tenantId: c.h.tenant } })).toBe(1);
    const reused = await post('admissions', c.reception, {
      ...request1,
      patientId: await patient(c),
      bedId: c.beds.open[1],
    }).expect(409);
    expect(reused.body.reason).toBe('REQUEST_KEY_REUSED');
  });

  it('refuses bad input and unknown people, and says when the number series is missing', async () => {
    const c = await hospital('AV');
    const patientId = await patient(c);
    const reason = async (extra: object) =>
      (await post('admissions', c.reception, body(c, patientId, extra)).expect(400)).body
        .reason as string;
    expect(await reason({ reason: '' })).toBe('REQUIRED');
    expect(await reason({ source: 'WALK_IN' })).toBe('CHOICE_INVALID');
    expect(await reason({ mlc: 'no' })).toBe('NOT_TRUE_OR_FALSE');
    expect(await reason({ attenderPhone: 'call me' })).toBe('PHONE_INVALID');
    expect(await reason({ admittedAt: '2026-11-25T10:00:00Z' })).toBe('DATE_IN_FUTURE');
    expect(await reason({ admittedAt: '2026-09-01T10:00:00Z' })).toBe('DATE_TOO_OLD');
    expect(await reason({ admittedAt: '2026-11-24' })).toBe('DATE_INVALID');
    expect(await reason({ consultantId: 'nobody-here' })).toBe('DOCTOR_UNKNOWN');
    expect(await reason({ patientId: 'nobody-here' })).toBe('PATIENT_UNKNOWN');
    expect(await reason({ ipNumber: '2026/0009' })).toBe('UNKNOWN_FIELD');
    expect(await owner.numberSeries.count({ where: { tenantId: c.h.tenant } })).toBe(0);
    await owner.numberSeriesSettings.delete({
      where: { tenantId_series: { tenantId: c.h.tenant, series: 'IP_ADMISSION' } },
    });
    const none = await post('admissions', c.reception, body(c, patientId)).expect(409);
    expect(none.body.reason).toBe('NUMBER_SERIES_NOT_CONFIGURED');
  });

  it('a male only or female only ward refuses the other sex, and a patient with none recorded', async () => {
    const c = await hospital('AG');
    for (const [gender, bedId, reason] of [
      ['F', c.beds.men[0]!, 'MALE_ONLY_WARD'],
      ['M', c.beds.women[0]!, 'FEMALE_ONLY_WARD'],
      [null, c.beds.men[0]!, 'MALE_ONLY_WARD'],
      ['O', c.beds.women[0]!, 'FEMALE_ONLY_WARD'],
    ] as const) {
      const res = await post(
        'admissions',
        c.reception,
        body(c, await patient(c, gender), { bedId }),
      ).expect(409);
      expect(res.body.reason).toBe(reason);
    }
    await admit(c, await patient(c, 'M'), c.beds.men[0]!);
    await admit(c, await patient(c, 'F'), c.beds.women[0]!);
    await admit(c, await patient(c, null), c.beds.open[0]!);
  });

  // ------------------------------------------------------------------ the board and waiting list

  it('shows who is where and who waits; allotting a bed completes the admission', async () => {
    const c = await hospital('AW');
    const waiting = await admit(c, await patient(c, 'M', 'Suresh Patil'), null);
    let board = (await get('bed-board', c.nurse).expect(200)).body;
    expect(board.waiting).toMatchObject([{ admissionId: waiting.id, name: 'Suresh Patil' }]);
    const counts = async () => (await get('dashboard', c.nurse).expect(200)).body;
    expect(await counts()).toEqual({
      bedsInUse: 0,
      free: 7,
      cleaning: 0,
      admittedToday: 1,
      waiting: 1,
      admissionsByDay: expect.arrayContaining([{ date: '2026-11-24', count: 1 }]),
    });
    await post(`admissions/${waiting.id}/bed`, c.reception, { bedId: c.beds.open[0] }).expect(200);
    board = (await get('bed-board', c.nurse).expect(200)).body;
    expect(board.waiting).toEqual([]);
    expect(await boardBed(c, c.beds.open[0]!)).toMatchObject({
      status: 'OCCUPIED',
      occupant: { name: 'Suresh Patil', ipNumber: waiting.ipNumber },
    });
    expect(await counts()).toMatchObject({ bedsInUse: 1, free: 6, waiting: 0 });
    const second = await post(`admissions/${waiting.id}/bed`, c.reception, {
      bedId: c.beds.open[1],
    }).expect(409);
    expect(second.body.reason).toBe('ALREADY_IN_A_BED');
  });

  it('the board permission alone shows free or taken, never who; the free beds carry no patient', async () => {
    const c = await hospital('AB');
    await admit(c, await patient(c, 'M', 'Suresh Patil'), c.beds.open[0]!);
    await admit(c, await patient(c, 'F', 'Kavya Shetty'), null);
    const porter = await kit.person(c.h, 'porter', [c.h.main], {
      permissions: ['ipd.board.read'],
      scope: 'BRANCH',
    });
    const board = (await get('bed-board', porter.token(c.h.main)).expect(200)).body;
    expect(JSON.stringify(board)).not.toMatch(/Suresh|Kavya|2026\//);
    expect(board.waiting).toEqual([]);
    const rooms = (await get('rooms', c.doctor).expect(200)).body;
    expect(rooms.categories).toEqual([{ id: c.categoryId, name: 'General' }]);
    expect(JSON.stringify(rooms)).not.toMatch(/Suresh|Kavya/);
    await get('rooms', porter.token(c.h.main)).expect(403);
  });

  it('a time without seconds in the same minute counts as that moment; a fast device clock as now', async () => {
    const c = await hospital('AM');
    clock.set(new Date('2026-11-24T04:30:40Z'));
    const a = await admit(c, await patient(c), c.beds.open[0]!, {
      admittedAt: '2026-11-24T04:33:00Z',
    });
    await post(`admissions/${a.id}/transfer`, c.reception, {
      bedId: c.beds.open[1],
      fromBedId: c.beds.open[0],
      reason: 'Move',
      at: '2026-11-24T04:30:00Z',
    }).expect(200);
    await post(`beds/${c.beds.open[0]}/cleaned`, c.reception).expect(200);
    await admit(c, await patient(c), c.beds.open[0]!, { admittedAt: '2026-11-24T04:30:00Z' });
    clock.set(NOW);
  });

  // ------------------------------------------------------------------ transfers and cleaning

  it('a transfer closes the old bed history, opens the new one and leaves the old bed to be cleaned', async () => {
    const c = await hospital('AT');
    const a = await admit(c, await patient(c), c.beds.open[0]!, {
      admittedAt: '2026-11-22T06:00:00Z',
    });
    const move = (extra: object) =>
      post(`admissions/${a.id}/transfer`, c.reception, {
        bedId: c.beds.open[1],
        fromBedId: c.beds.open[0],
        reason: 'Needs a quieter bed',
        ...extra,
      });
    expect((await move({ at: '2026-11-21T06:00:00Z' }).expect(400)).body.reason).toBe(
      'BEFORE_LAST_MOVE',
    );
    expect((await move({ reason: '' }).expect(400)).body.reason).toBe('REQUIRED');
    expect((await move({ bedId: c.beds.open[0] }).expect(409)).body.reason).toBe('SAME_BED');
    await move({ at: '2026-11-23T06:00:00Z' }).expect(200);
    // a screen that still shows the old bed cannot move the patient a second time
    expect((await move({ bedId: c.beds.open[2] }).expect(409)).body.reason).toBe('BED_CHANGED');
    expect((await boardBed(c, c.beds.open[0]!)).status).toBe('CLEANING');
    expect((await boardBed(c, c.beds.open[1]!)).status).toBe('OCCUPIED');
    // a bed being cleaned takes nobody
    const next = await patient(c);
    const refused = await post(
      'admissions',
      c.reception,
      body(c, next, { bedId: c.beds.open[0] }),
    ).expect(409);
    expect(refused.body.reason).toBe('BED_BEING_CLEANED');
    await post(`beds/${c.beds.open[0]}/cleaned`, c.reception).expect(200);
    expect(
      (await post(`beds/${c.beds.open[0]}/cleaned`, c.reception).expect(409)).body.reason,
    ).toBe('NOT_BEING_CLEANED');
    // a date before the last person left that bed would overlap them
    const overlap = await post(
      'admissions',
      c.reception,
      body(c, next, { bedId: c.beds.open[0], admittedAt: '2026-11-22T12:00:00Z' }),
    ).expect(409);
    expect(overlap.body.reason).toBe('BED_NOT_FREE_THEN');
    await admit(c, next, c.beds.open[0]!);
    const file = (await get(`admissions/${a.id}`, c.doctor).expect(200)).body;
    expect(file.history).toMatchObject([
      { wardName: 'Open ward', bedNo: 1, to: '2026-11-23T06:00:00.000Z', reason: null },
      { wardName: 'Open ward', bedNo: 2, to: null, reason: 'Needs a quieter bed' },
    ]);
    expect(file.patient).toMatchObject({ gender: 'M', ageYears: 58 });
    expect(file.consultantName).toBe('Dr. Prakash Rao');
  });

  it('the database never changes a closed bed row, an IP number or the patient of an admission', async () => {
    const c = await hospital('AD');
    const a = await admit(c, await patient(c), c.beds.open[0]!);
    await post(`admissions/${a.id}/transfer`, c.reception, {
      bedId: c.beds.open[1],
      fromBedId: c.beds.open[0],
      reason: 'Move',
    }).expect(200);
    const closed = await owner.ipdBedAssignment.findFirstOrThrow({
      where: { admissionId: a.id, toAt: { not: null } },
    });
    await expect(
      owner.ipdBedAssignment.update({ where: { id: closed.id }, data: { toAt: new Date() } }),
    ).rejects.toThrow(/closed bed assignment/);
    const open = await owner.ipdBedAssignment.findFirstOrThrow({
      where: { admissionId: a.id, toAt: null },
    });
    await expect(
      owner.ipdBedAssignment.update({ where: { id: open.id }, data: { bedId: c.beds.open[2]! } }),
    ).rejects.toThrow(/only be ended/);
    await expect(
      owner.ipdAdmission.update({ where: { id: a.id }, data: { ipNumber: '2026/9999' } }),
    ).rejects.toThrow(/keeps its hospital, branch, patient and IP number/);
  });

  // ------------------------------------------------------------------ two at once

  it('two receptionists allotting one bed at the same moment: one wins', async () => {
    const c = await hospital('AC');
    const patients = await Promise.all(Array.from({ length: 6 }, () => patient(c)));
    const results = await Promise.all(
      patients.map((p) => post('admissions', c.reception, body(c, p, { bedId: c.beds.open[0] }))),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    for (const r of results.filter((x) => x.status !== 201)) {
      expect([r.status, r.body.reason]).toEqual([409, 'BED_TAKEN']);
    }
    // the losers took no IP number
    expect((await admit(c, await patient(c), null)).ipNumber).toBe('2026/0002');
  });

  it('two waiting patients, one bed; one patient, two beds: each time only one move succeeds', async () => {
    const c = await hospital('AE');
    const one = await admit(c, await patient(c), null);
    const two = await admit(c, await patient(c), null);
    const bed = await Promise.all(
      [one, two].map((a) => post(`admissions/${a.id}/bed`, c.reception, { bedId: c.beds.open[0] })),
    );
    expect(bed.map((r) => r.status).sort()).toEqual([200, 409]);
    const three = await admit(c, await patient(c), null);
    const twice = await Promise.all(
      [c.beds.open[1]!, c.beds.open[2]!].map((bedId) =>
        post(`admissions/${three.id}/bed`, c.reception, { bedId }),
      ),
    );
    expect(twice.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await owner.ipdBedAssignment.count({ where: { admissionId: three.id, toAt: null } }),
    ).toBe(1);
  });

  // ------------------------------------------------------------------ the Phase 2 rule, now real

  it('a bed, ward or category that has had a patient cannot be removed, only switched off', async () => {
    const c = await hospital('AR');
    const a = await admit(c, await patient(c), c.beds.men[0]!);
    const off = (path: string) => http().put(`/ipd/${path}`).set(auth(c.admin));
    for (const path of [`beds/${c.beds.men[0]}`, `wards/${c.wards.men}`]) {
      const res = await off(path).send({ active: false }).expect(409);
      expect(res.body.reason).toBe('BED_OCCUPIED');
    }
    expect(
      (await off(`wards/${c.wards.men}`).send({ gender: 'FEMALE_ONLY' }).expect(409)).body.reason,
    ).toBe('GENDER_IN_USE');
    await post(`admissions/${a.id}/transfer`, c.reception, {
      bedId: c.beds.open[0],
      fromBedId: c.beds.men[0],
      reason: 'Move',
    }).expect(200);
    // empty now, but it has had a patient
    for (const path of [
      `beds/${c.beds.men[0]}/remove`,
      `wards/${c.wards.men}/remove`,
      `categories/${c.categoryId}/remove`,
    ]) {
      expect((await post(path, c.admin).expect(409)).body.reason).toBe('HAS_HAD_PATIENT');
    }
    await off(`beds/${c.beds.men[0]}`).send({ active: false }).expect(200);
    await off(`wards/${c.wards.men}`).send({ active: false }).expect(200);
    // a ward nobody was ever in can still be removed
    await post(`wards/${c.wards.women}/remove`, c.admin).expect(200);
  });

  // ------------------------------------------------------------------ list and isolation

  it('lists with filters and finds by name, IP number or ward', async () => {
    const c = await hospital('AL');
    const inBed = await admit(c, await patient(c, 'M', 'Mahesh Hegde'), c.beds.men[0]!);
    const waiting = await admit(c, await patient(c, 'F', 'Kavya Shetty'), null);
    const ids = async (query: string) =>
      (await get(`admissions?${query}`, c.nurse).expect(200)).body.items.map(
        (i: { id: string }) => i.id,
      );
    expect((await ids('')).sort()).toEqual([inBed.id, waiting.id].sort());
    expect(await ids('q=mahesh')).toEqual([inBed.id]);
    expect(await ids(`q=${encodeURIComponent(waiting.ipNumber)}`)).toEqual([waiting.id]);
    expect(await ids('q=men%20ward')).toEqual([inBed.id]);
    expect(await ids('q=Men%20ward%2C%20bed%201')).toEqual([inBed.id]);
    expect(await ids('q=bed%201')).toEqual([inBed.id]);
    expect(await ids('q=Men%20ward%2C%20bed%202')).toEqual([]);
    expect(await ids(`categoryId=${c.categoryId}`)).toEqual([inBed.id]);
    expect(await ids(`doctorId=${c.doctorId}&status=all`)).toHaveLength(2);
    expect(await ids('status=discharged')).toEqual([]);
    await get('admissions?status=gone', c.nurse).expect(400);
  });

  it('another branch or hospital sees nothing and changes nothing', async () => {
    const c = await hospital('AX');
    const d = await hospital('AY');
    const a = await admit(c, await patient(c), c.beds.open[0]!);
    for (const token of [c.receptionEast, d.reception, d.admin]) {
      await get(`admissions/${a.id}`, token).expect(404);
      await post(`admissions/${a.id}/transfer`, token, {
        bedId: c.beds.open[1],
        fromBedId: c.beds.open[0],
        reason: 'x',
      }).expect(404);
      expect((await get('admissions?status=all', token).expect(200)).body.items).toEqual([]);
    }
    // another hospital's bed, doctor and patient are unknown here
    const mine = await patient(d);
    await post('admissions', d.reception, body(d, mine, { bedId: c.beds.open[1] })).expect(404);
    await post('admissions', d.reception, body(d, mine, { consultantId: c.doctorId })).expect(400);
    await post('admissions', d.reception, body(d, await patient(c))).expect(400);
    // the other branch cannot take a bed of this one
    await post(
      'admissions',
      c.receptionEast,
      body(c, await patient(c), { bedId: c.beds.open[1] }),
    ).expect(400);
  });

  it('keeps an activity line with the IP number only', async () => {
    const c = await hospital('AZ');
    const a = await admit(c, await patient(c, 'M', 'Anil Joshi'), c.beds.open[0]!);
    await get(`admissions/${a.id}/slip`, c.nurse).expect(200);
    const rows = await owner.auditLog.findMany({ where: { tenantId: c.h.tenant } });
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(['IPD_ADMISSION_CREATE', 'IPD_ADMISSION_SLIP_PRINT']),
    );
    expect(rows.find((r) => r.action === 'IPD_ADMISSION_CREATE')!.entityLabel).toBe(a.ipNumber);
    expect(JSON.stringify(rows.map((r) => [r.entityLabel, r.metadata]))).not.toContain('Anil');
  });

  // ------------------------------------------------------------------ cancel and correct

  const put = (path: string, token: string, body: object) =>
    http().put(`/ipd/${path}`).set(auth(token)).send(body);

  const fileOf = async (c: Cast, id: string) =>
    (await get(`admissions/${id}`, c.reception).expect(200)).body;

  const details = (c: Cast, version: number, extra: object = {}) => ({
    version,
    source: 'OPD',
    consultantId: c.doctorId,
    reason: 'Fever for observation',
    mlc: false,
    insured: false,
    ...extra,
  });

  it('only an administrator cancels: the bed goes to cleaning and the record stays', async () => {
    const c = await hospital('CA');
    const patientId = await patient(c, 'M', 'Suresh Naik');
    const a = await admit(c, patientId, c.beds.open[0]!);
    for (const token of [c.reception, c.nurse, c.doctor, c.nobody]) {
      await post(`admissions/${a.id}/cancel`, token, { reason: 'Wrong patient' }).expect(403);
    }
    await post(`admissions/${a.id}/cancel`, c.admin, {}).expect(400);
    await post(`admissions/${a.id}/cancel`, c.admin, { reason: '   ' }).expect(400);
    await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Wrong patient' }).expect(200);

    expect((await boardBed(c, c.beds.open[0]!)).status).toBe('CLEANING');
    const file = await fileOf(c, a.id);
    expect(file).toMatchObject({
      status: 'CANCELLED',
      ipNumber: a.ipNumber,
      bed: null,
      cancelled: { reason: 'Wrong patient' },
    });
    expect(file.cancelled.by).toBeTruthy();
    expect(file.history).toHaveLength(1);
    expect(file.history[0].to).not.toBeNull();

    const listed = async (status: string) =>
      (await get(`admissions?status=${status}`, c.reception).expect(200)).body.items.map(
        (r: { id: string }) => r.id,
      );
    expect(await listed('in')).toEqual([]);
    expect(await listed('discharged')).toEqual([]);
    expect(await listed('all')).toEqual([a.id]);
    const counts = (await get('dashboard', c.reception).expect(200)).body;
    expect(counts).toMatchObject({ bedsInUse: 0, admittedToday: 0, waiting: 0, cleaning: 1 });

    // the patient can be admitted again, with a new IP number, even dated before the cancelled one
    await post(`beds/${c.beds.open[0]}/cleaned`, c.reception).expect(200);
    const again = await admit(c, patientId, c.beds.open[0]!, {
      admittedAt: new Date(NOW.getTime() - 3_600_000).toISOString(),
    });
    expect(again.ipNumber).not.toBe(a.ipNumber);

    const line = await owner.auditLog.findFirstOrThrow({
      where: { tenantId: c.h.tenant, action: 'IPD_ADMISSION_CANCEL' },
    });
    expect(line.entityLabel).toBe(a.ipNumber);
    expect(JSON.stringify(line.metadata)).not.toContain('Wrong');
  });

  it('a waiting admission can be cancelled; a cancelled or discharged one takes no change', async () => {
    const c = await hospital('CB');
    const a = await admit(c, await patient(c), null);
    await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Entered twice' }).expect(200);
    expect((await get('bed-board', c.reception).expect(200)).body.waiting).toEqual([]);

    const refusals = [
      await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Again' }),
      await post(`admissions/${a.id}/bed`, c.reception, { bedId: c.beds.open[0] }),
      await post(`admissions/${a.id}/transfer`, c.reception, {
        bedId: c.beds.open[1],
        fromBedId: c.beds.open[0],
        reason: 'Move',
      }),
      await put(`admissions/${a.id}/details`, c.reception, details(c, 0)),
      await post(`admissions/${a.id}/admitted-time`, c.admin, {
        version: 0,
        at: NOW.toISOString(),
        reason: 'Late',
      }),
    ];
    for (const r of refusals) {
      expect([r.status, r.body.reason]).toEqual([409, 'ADMISSION_CANCELLED']);
    }
    // the database refuses too, even for the owner login
    await expect(
      owner.ipdAdmission.update({ where: { id: a.id }, data: { reason: 'x' } }),
    ).rejects.toThrow(/cancelled admission/);

    const gone = await admit(c, await patient(c), null);
    await owner.ipdAdmission.update({ where: { id: gone.id }, data: { status: 'DISCHARGED' } });
    await post(`admissions/${gone.id}/cancel`, c.admin, { reason: 'Late' }).expect(404);
  });

  it('keeps the old value of every edited detail, and refuses an edit from an old screen', async () => {
    const c = await hospital('CC');
    // insured from the start: the billing type itself has its own window, and Edit details refuses to change it
    const a = await admit(c, await patient(c), c.beds.open[0]!, { insured: true });
    const sent = (version: number, extra: object = {}) =>
      details(c, version, { insured: true, ...extra });
    for (const token of [c.nurse, c.doctor, c.nobody]) {
      await put(`admissions/${a.id}/details`, token, sent(0)).expect(403);
    }
    await put(`admissions/${a.id}/details`, c.receptionEast, sent(0)).expect(404);
    const same = await put(`admissions/${a.id}/details`, c.reception, sent(0)).expect(400);
    expect(same.body.reason).toBe('NOTHING_TO_CHANGE');
    for (const extra of [
      { patientId: 'another' },
      { ipNumber: '2026/0009' },
      { admittedAt: NOW.toISOString() },
      { status: 'CANCELLED' },
      { bedId: c.beds.open[1] },
      { consultantId: 'nosuchdoctor' },
      { attenderPhone: 'abc' },
    ]) {
      await put(`admissions/${a.id}/details`, c.reception, sent(0, extra)).expect(400);
    }

    await put(
      `admissions/${a.id}/details`,
      c.reception,
      sent(0, {
        reason: 'Dengue suspected',
        insurerName: 'National Insurance',
        policyNumber: 'P-100',
        attenderName: 'Meena',
      }),
    ).expect(200);
    const stale = await put(
      `admissions/${a.id}/details`,
      c.reception,
      sent(0, { reason: 'Something else' }),
    ).expect(409);
    expect(stale.body.reason).toBe('DETAILS_CHANGED');
    await put(
      `admissions/${a.id}/details`,
      c.reception,
      sent(1, { reason: 'Dengue', attenderName: 'Meena' }),
    ).expect(200);

    const file = await fileOf(c, a.id);
    expect(file).toMatchObject({ reason: 'Dengue', insured: true, insurerName: null, version: 2 });
    expect(file.changes).toHaveLength(2);
    expect(file.changes[1].fields).toEqual(
      expect.arrayContaining([
        { field: 'reason', old: 'Fever for observation', new: 'Dengue suspected' },
        { field: 'insurerName', old: null, new: 'National Insurance' },
        { field: 'attenderName', old: null, new: 'Meena' },
      ]),
    );
    expect(file.changes[0].fields).toContainEqual({
      field: 'insurerName',
      old: 'National Insurance',
      new: null,
    });

    const row = await owner.ipdAdmissionChange.findFirstOrThrow({ where: { admissionId: a.id } });
    await expect(
      owner.ipdAdmissionChange.update({ where: { id: row.id }, data: { reason: 'x' } }),
    ).rejects.toThrow(/append-only/);
    await expect(owner.ipdAdmissionChange.delete({ where: { id: row.id } })).rejects.toThrow(
      /append-only/,
    );
    const lines = await owner.auditLog.findMany({
      where: { tenantId: c.h.tenant, action: 'IPD_ADMISSION_UPDATE' },
    });
    expect(lines).toHaveLength(2);
    expect(JSON.stringify(lines.map((l) => l.metadata))).not.toMatch(/Dengue|Meena|National/);
  });

  it('shows the names of the old and the new consultant in the history', async () => {
    const c = await hospital('CD');
    const a = await admit(c, await patient(c), null);
    const person = await kit.person(c.h, 'doc2', [c.h.main], {
      permissions: [],
      scope: 'BRANCH',
    });
    const second = await owner.doctorProfile.create({
      data: {
        tenantId: c.h.tenant,
        userId: person.id,
        code: 'DR002',
        printedName: 'Dr. Kavya Shetty',
      },
    });
    await put(
      `admissions/${a.id}/details`,
      c.reception,
      details(c, 0, { consultantId: second.id }),
    ).expect(200);
    expect((await fileOf(c, a.id)).changes[0].fields).toEqual([
      { field: 'consultant', old: 'Dr. Prakash Rao', new: 'Dr. Kavya Shetty' },
    ]);
  });

  it('dates an admission, a move and a correction back only as far as the hospital says', async () => {
    const c = await hospital('BD');
    const elsewhere = await hospital('BE');
    const setup = async (token: string) => (await get('setup', token).expect(200)).body.backDates;
    const save = (token: string, sent: object) =>
      http().put('/ipd/settings/backdate-days').set(auth(token)).send(sent);
    const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
    const branchSetup = await kit.person(c.h, 'bsetup', [c.h.main], {
      permissions: ['ipd.setup.write', 'ipd.board.read'],
      scope: 'BRANCH',
    });

    expect(await setup(c.admin)).toEqual({ days: 30, minDays: 1, maxDays: 90, canEdit: true });
    expect(await setup(branchSetup.token(c.h.main))).toMatchObject({ canEdit: false });
    const refused = await save(branchSetup.token(c.h.main), { days: 5 }).expect(403);
    expect(refused.body.code).toBe('BRANCH_SCOPE_FORBIDDEN');
    await save(c.reception, { days: 5 }).expect(403);
    for (const bad of [{}, { days: 0 }, { days: 91 }, { days: 1.5 }, { days: '7' }]) {
      await save(c.admin, bad).expect(400);
    }
    await save(c.admin, { days: 5, tenantId: elsewhere.h.tenant }).expect(400);
    await save(c.admin, { days: 5 }).expect(200);
    expect(await setup(c.admin)).toMatchObject({ days: 5 });
    expect(await setup(elsewhere.admin)).toMatchObject({ days: 30 });
    expect(
      await owner.auditLog.count({
        where: { tenantId: c.h.tenant, action: 'IPD_BACKDATE_DAYS_UPDATE' },
      }),
    ).toBe(1);

    const patientId = await patient(c);
    const old = await post(
      'admissions',
      c.reception,
      body(c, patientId, { admittedAt: ago(6) }),
    ).expect(400);
    expect(old.body).toMatchObject({ reason: 'DATE_TOO_OLD', maxDays: 5 });
    const sent = body(c, patientId, { admittedAt: ago(4) });
    const a = (await post('admissions', c.reception, sent).expect(201)).body as { id: string };

    const bed = await post(`admissions/${a.id}/bed`, c.reception, {
      bedId: c.beds.open[0],
      at: ago(6),
    }).expect(400);
    expect(bed.body).toMatchObject({ reason: 'DATE_TOO_OLD', maxDays: 5 });
    await post(`admissions/${a.id}/bed`, c.reception, {
      bedId: c.beds.open[0],
      at: ago(3),
    }).expect(200);
    const move = await post(`admissions/${a.id}/transfer`, c.reception, {
      bedId: c.beds.open[1],
      fromBedId: c.beds.open[0],
      at: ago(6),
      reason: 'x',
    }).expect(400);
    expect(move.body.reason).toBe('DATE_TOO_OLD');

    // the correction is counted from when the admission was entered (now), not from its date four days ago
    const path = `admissions/${a.id}/admitted-time`;
    const far = await post(path, c.admin, { version: 0, at: ago(10), reason: 'x' }).expect(400);
    expect(far.body).toMatchObject({ reason: 'CORRECTION_TOO_EARLY', maxDays: 5 });

    // back-dating it the full number again (twice over in all) is refused; the exact edge is allowed
    const later = await post(
      'admissions',
      c.reception,
      body(c, await patient(c), { admittedAt: ago(4) }),
    ).expect(201);
    const corrected = `admissions/${(later.body as { id: string }).id}/admitted-time`;
    for (const days of [10, 6]) {
      const twice = await post(corrected, c.admin, {
        version: 0,
        at: ago(days),
        reason: 'x',
      }).expect(400);
      expect(twice.body).toMatchObject({ reason: 'CORRECTION_TOO_EARLY', maxDays: 5 });
    }
    // a year of three or two digits is older than any limit, not later than it
    for (const at of ['0999-01-01T10:00:00Z', '0099-12-31T10:00:00Z']) {
      const ancient = await post(corrected, c.admin, { version: 0, at, reason: 'x' }).expect(400);
      expect(ancient.body).toMatchObject({ reason: 'CORRECTION_TOO_EARLY', maxDays: 5 });
    }
    // five periods of 24 hours before it was entered, as for a new admission; later days do not move the edge
    clock.set(new Date(NOW.getTime() + 2 * 86_400_000));
    const beyond = new Date(Date.parse(ago(5)) - 60_000).toISOString();
    const over = await post(corrected, c.admin, { version: 0, at: beyond, reason: 'x' }).expect(
      400,
    );
    expect(over.body).toMatchObject({ reason: 'CORRECTION_TOO_EARLY', maxDays: 5 });
    await post(corrected, c.admin, { version: 0, at: ago(5), reason: 'x' }).expect(200);
    clock.set(NOW);
    // a new admission has the very same edge when it is entered
    const early = await post(
      'admissions',
      c.reception,
      body(c, await patient(c), { admittedAt: beyond }),
    ).expect(400);
    expect(early.body).toMatchObject({ reason: 'DATE_TOO_OLD', maxDays: 5 });
    await post('admissions', c.reception, body(c, await patient(c), { admittedAt: ago(5) })).expect(
      201,
    );

    // a press repeated after the number was lowered still gets its admission
    clock.set(new Date(NOW.getTime() + 1000));
    await save(c.admin, { days: 1 }).expect(200);
    await post('admissions', c.reception, sent).expect(201);
    clock.set(NOW);
  });

  it('only an administrator corrects the admission time, with a reason, within limits', async () => {
    const c = await hospital('CE');
    const a = await admit(c, await patient(c), c.beds.open[0]!);
    const at = new Date(NOW.getTime() - 2 * 86_400_000).toISOString();
    const path = `admissions/${a.id}/admitted-time`;
    for (const token of [c.reception, c.nurse, c.nobody]) {
      await post(path, token, { version: 0, at, reason: 'Came earlier' }).expect(403);
    }
    await post(path, c.admin, { version: 0, at }).expect(400);
    await post(path, c.admin, {
      version: 0,
      at: new Date(NOW.getTime() + 3_600_000).toISOString(),
      reason: 'x',
    }).expect(400);
    const old = await post(path, c.admin, {
      version: 0,
      at: new Date(NOW.getTime() - 40 * 86_400_000).toISOString(),
      reason: 'x',
    }).expect(400);
    expect(old.body.reason).toBe('CORRECTION_TOO_EARLY');
    await post(path, c.admin, { version: 0, at, reason: 'Came earlier' }).expect(200);

    const file = await fileOf(c, a.id);
    expect(file.admittedAt).toBe(at);
    expect(file.recordedAdmittedAt).toBe(NOW.toISOString());
    expect(file.history[0].from).toBe(NOW.toISOString());
    expect(file.changes[0]).toMatchObject({
      reason: 'Came earlier',
      fields: [{ field: 'admittedAt', old: NOW.toISOString(), new: at }],
    });
    const row = await owner.ipdAdmission.findFirstOrThrow({ where: { id: a.id } });
    expect(row.admittedAt.toISOString()).toBe(NOW.toISOString());
    await expect(
      owner.ipdAdmission.update({ where: { id: a.id }, data: { admittedAt: new Date() } }),
    ).rejects.toThrow(/recorded time/);
    // two days back: no longer admitted today
    expect((await get('dashboard', c.reception).expect(200)).body.admittedToday).toBe(0);

    await post(`admissions/${a.id}/transfer`, c.reception, {
      bedId: c.beds.open[1],
      fromBedId: c.beds.open[0],
      reason: 'Move',
    }).expect(200);
    clock.set(new Date(NOW.getTime() + 7_200_000));
    const late = await post(path, c.admin, {
      version: 1,
      at: new Date(NOW.getTime() + 3_600_000).toISOString(),
      reason: 'x',
    });
    clock.set(NOW);
    expect([late.status, late.body.reason]).toEqual([400, 'AFTER_FIRST_MOVE']);
  });

  it('sorts by the corrected time, and never moves a wait past the bed it ended in', async () => {
    const c = await hospital('CG');
    const first = await admit(c, await patient(c), null);
    const second = await admit(c, await patient(c), null);
    const day = 86_400_000;
    const correct = (id: string, at: number, version = 0) =>
      post(`admissions/${id}/admitted-time`, c.admin, {
        version,
        at: new Date(at).toISOString(),
        reason: 'Came earlier',
      });
    await correct(second.id, NOW.getTime() - 3 * day).expect(200);
    const list = (await get('admissions', c.reception).expect(200)).body.items;
    expect(list.map((r: { id: string }) => r.id)).toEqual([first.id, second.id]);
    const board = (await get('bed-board', c.reception).expect(200)).body;
    expect(board.waiting.map((r: { admissionId: string }) => r.admissionId)).toEqual([
      second.id,
      first.id,
    ]);

    clock.set(new Date(NOW.getTime() + 7_200_000));
    await post(`admissions/${first.id}/bed`, c.reception, { bedId: c.beds.open[0] }).expect(200);
    clock.set(new Date(NOW.getTime() + 14_400_000));
    const refused = await correct(first.id, NOW.getTime() + 10_800_000);
    const allowed = await correct(first.id, NOW.getTime() + 3_600_000);
    clock.set(NOW);
    expect([refused.status, refused.body.reason]).toEqual([400, 'AFTER_BED_GIVEN']);
    expect(allowed.status).toBe(200);
  });

  it('cancel and transfer at the same moment leave one consistent state', async () => {
    const c = await hospital('CF');
    for (let round = 0; round < 3; round += 1) {
      const a = await admit(c, await patient(c), c.beds.open[0]!);
      const [cancel, move] = await Promise.all([
        post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Error' }),
        post(`admissions/${a.id}/transfer`, c.reception, {
          bedId: c.beds.open[1],
          fromBedId: c.beds.open[0],
          reason: 'Move',
        }),
      ]);
      expect(cancel.status).toBe(200);
      expect([200, 409]).toContain(move.status);
      expect(await owner.ipdBedAssignment.count({ where: { admissionId: a.id, toAt: null } })).toBe(
        0,
      );
      await owner.ipdBed.updateMany({
        where: { tenantId: c.h.tenant },
        data: { cleaningSince: null },
      });
    }
  });

  it('a new table that points at an admission must be added to what stops a cancel', async () => {
    const rows = await owner.$queryRaw<{ name: string }[]>`
      SELECT DISTINCT conrelid::regclass::text AS name FROM pg_constraint
      WHERE contype = 'f' AND confrelid = 'ipd_admissions'::regclass ORDER BY 1`;
    // bed history and the change history do not stop a cancel. Deposits or sheets would:
    // add their check to IpdAdmissionsService.cancel, then add the table here.
    expect(rows.map((r) => r.name)).toEqual([
      'ipd_admission_changes',
      'ipd_bed_assignments',
      // a waiting cancel request does not stop a cancel: the cancel closes it
      'ipd_cancel_requests',
      // cancel checks these: see assertCancellable
      'ipd_charges',
      'ipd_discounts',
      // a test or scan still ordered stops a cancel
      'ipd_orders',
      // tally entries do not stop a cancel: a signed one has a tally charge, which does, and an unsigned one
      // can no longer be signed on a cancelled admission
      'ipd_tally_entries',
      'ipd_tally_signatures',
      // a changed visit amount does not stop a cancel: its charge is a tally charge, which does
      'ipd_visit_fee_overrides',
      // the shared money tables: deposit money still held stops a cancel (the ledger, receipts, refund
      // requests and refunds follow from the payments)
      'ledger_entries',
      'payments',
      'receipts',
      'refund_requests',
      'refunds',
    ]);
  });

  // ------------------------------------------------------------------ read-only fields of the screens

  it('counts admissions of the last 7 days by the hospital calendar, without cancelled ones', async () => {
    const c = await hospital('DA');
    const day = 86_400_000;
    const at = (days: number) => ({
      admittedAt: new Date(NOW.getTime() - days * day).toISOString(),
    });
    await admit(c, await patient(c), null);
    await admit(c, await patient(c), null, at(2));
    await admit(c, await patient(c), null, at(2));
    await admit(c, await patient(c), null, at(6));
    await admit(c, await patient(c), null, at(7));
    // just after and just before hospital midnight, where the UTC date differs from the hospital's
    await admit(c, await patient(c), null, { admittedAt: '2026-11-23T19:00:00.000Z' });
    await admit(c, await patient(c), null, { admittedAt: '2026-11-17T19:00:00.000Z' });
    await admit(c, await patient(c), null, { admittedAt: '2026-11-17T18:00:00.000Z' });
    const wrong = await admit(c, await patient(c), null, at(1));
    await post(`admissions/${wrong.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    const moved = await admit(c, await patient(c), null);
    await post(`admissions/${moved.id}/admitted-time`, c.admin, {
      version: 0,
      at: at(3).admittedAt,
      reason: 'Came earlier',
    }).expect(200);

    const counts = (await get('dashboard', c.reception).expect(200)).body;
    expect(counts.admissionsByDay).toEqual([
      { date: '2026-11-18', count: 2 },
      { date: '2026-11-19', count: 0 },
      { date: '2026-11-20', count: 0 },
      { date: '2026-11-21', count: 1 },
      { date: '2026-11-22', count: 2 },
      { date: '2026-11-23', count: 0 },
      { date: '2026-11-24', count: 2 },
    ]);
    expect(counts.admittedToday).toBe(2);
    // the other branch counts its own
    const east = (await get('dashboard', c.receptionEast).expect(200)).body;
    expect(east.admissionsByDay.map((d: { count: number }) => d.count)).toEqual([
      0, 0, 0, 0, 0, 0, 0,
    ]);
    await get('dashboard', c.doctor).expect(403);
  });

  it('gives the billing type on the list, filters by it and counts the insured in hospital', async () => {
    const c = await hospital('DB');
    const insured = await admit(c, await patient(c), null, {
      insured: true,
      insurerName: 'National Insurance',
    });
    const own = await admit(c, await patient(c), null);
    const list = async (query: string) =>
      (await get(`admissions${query}`, c.reception).expect(200)).body;
    const ids = (body: { items: { id: string }[] }) => body.items.map((r) => r.id);
    const all = await list('');
    expect(all.insuredInHospital).toBe(1);
    expect(all.items.map((r: { id: string; insured: boolean }) => [r.id, r.insured])).toEqual([
      [own.id, false],
      [insured.id, true],
    ]);
    expect(ids(await list('?billing=insurance'))).toEqual([insured.id]);
    const selfPay = await list('?billing=selfpay');
    expect(ids(selfPay)).toEqual([own.id]);
    expect(selfPay.insuredInHospital).toBe(1);
    await get('admissions?billing=cash', c.reception).expect(400);
    // nothing about the insurer on the list
    expect(JSON.stringify(all)).not.toContain('National');
  });

  it('gives the admission time of a bed only with the name, to who may read admissions', async () => {
    const c = await hospital('DC');
    await admit(c, await patient(c), c.beds.open[0]!, {
      admittedAt: new Date(NOW.getTime() - 86_400_000).toISOString(),
    });
    const occupant = async (token: string) => {
      const board = (await get('bed-board', token).expect(200)).body;
      return board.wards
        .flatMap((w: { beds: unknown[] }) => w.beds)
        .find((b: { id: string }) => b.id === c.beds.open[0]).occupant;
    };
    expect((await occupant(c.reception)).admittedAt).toBe(
      new Date(NOW.getTime() - 86_400_000).toISOString(),
    );
    const boardOnly = await kit.person(c.h, 'boardonly', [c.h.main], {
      permissions: ['ipd.board.read'],
      scope: 'BRANCH',
    });
    expect(await occupant(boardOnly.token(c.h.main))).toBeNull();
  });

  it('gives room rates to who admits or allots, and to nobody else', async () => {
    const c = await hospital('DD');
    await owner.ipdRoomRate.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        categoryId: c.categoryId,
        ratePaise: 100_000,
        effectiveFrom: new Date('2026-01-01'),
        createdBy: c.userId,
      },
    });
    await owner.ipdRoomRate.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        categoryId: c.categoryId,
        ratePaise: 999_900,
        effectiveFrom: new Date('2026-12-01'),
        createdBy: c.userId,
      },
    });
    const only = async (name: string, permissions: string[]) =>
      (await kit.person(c.h, name, [c.h.main], { permissions, scope: 'BRANCH' })).token(c.h.main);
    const creator = await only('creator', ['ipd.admissions.create']);
    const allotter = await only('allotter', ['ipd.beds.allot']);
    const reader = await only('billing', ['ipd.charges.read', 'ipd.board.read']);
    for (const token of [creator, allotter, c.reception, c.admin]) {
      const res = await get('room-rates', token).expect(200);
      // the rate in force today, not the one to come
      expect(res.body.items).toEqual([
        { categoryId: c.categoryId, name: 'General', ratePaise: 100_000 },
      ]);
    }
    for (const token of [c.nurse, c.doctor, reader, c.nobody]) {
      await get('room-rates', token).expect(403);
    }
    await http().get('/ipd/room-rates').expect(401);
    expect((await get('room-rates', c.receptionEast).expect(200)).body.items).toEqual([]);
    // the rooms list a nurse may read still carries no rate
    expect(JSON.stringify((await get('rooms', c.nurse).expect(200)).body)).not.toContain('100000');
  });
});
