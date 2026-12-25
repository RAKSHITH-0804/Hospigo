import type { INestApplication } from '@nestjs/common';
import { FakeClock } from '../../common/clock';
import type { Client } from 'pg';
import { createOwnerPrisma, createPgClient } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit, type IpdCast } from '../../database/ipd-test-kit';

prepareTestEnv();

// 24 Nov 2026, 10:00 in Asia/Kolkata
const NOW = new Date('2026-11-24T04:30:00Z');
const VISIT_FEE = 30_000;
const ECG = 20_000;

describe('IPD billing tally and visit fees (hospigo_test)', () => {
  jest.setTimeout(180_000);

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
  const { get, post, put, key, admit, account, deposit } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  /** A priced procedure (tests and scans are ordered, not written in the tally). */
  async function item(c: IpdCast, code: string, paise: number | null, extra: object = {}) {
    const row = await owner.chargeItem.create({
      data: { tenantId: c.h.tenant, code, name: code, kind: 'PROCEDURE', ...extra },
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

  async function hospital(label: string) {
    const c = await ipd.hospital(label);
    await put(`visit-fees/${c.doctorId}`, c.admin, {
      feePaise: VISIT_FEE,
      effectiveFrom: '2026-11-24',
    }).expect(200);
    return { ...c, ecg: await item(c, 'ECG', ECG) };
  }
  type Cast = Awaited<ReturnType<typeof hospital>>;

  const entry = (c: Cast, extra: object = {}) => ({
    date: '2026-11-23',
    kind: 'VISIT',
    doctorId: c.doctorId,
    quantity: 1,
    idempotencyKey: key(),
    ...extra,
  });
  const add = async (c: Cast, admissionId: string, extra: object = {}, token = c.nurse) =>
    (await post(`admissions/${admissionId}/tally`, token, entry(c, extra)).expect(201)).body
      .id as string;
  const procedure = (c: Cast, quantity = 1) => ({
    kind: 'PROCEDURE',
    chargeItemId: c.ecg,
    quantity,
  });
  const sign = (c: Cast, entryIds: string[], token = c.doctor) =>
    post('tally/sign', token, { entryIds });
  const reverse = (c: Cast, id: string, token = c.nurse, reason = 'Written twice') =>
    post(`tally/${id}/reverse`, token, { reason, idempotencyKey: key() });
  const tally = async (c: Cast, admissionId: string, token = c.reception) =>
    (await get(`admissions/${admissionId}/tally`, token).expect(200)).body;
  const tallyCharges = (admissionId: string) =>
    owner.ipdCharge.findMany({
      where: { admissionId, source: 'TALLY' },
      orderBy: [{ entryType: 'asc' }, { kind: 'asc' }, { amountPaise: 'asc' }],
    });

  it('keeps a dated visit fee for each doctor of the branch, set only by who sets up', async () => {
    const c = await hospital('TA');
    const setup = async () => (await get('setup', c.admin).expect(200)).body.visitFees;
    expect(await setup()).toEqual([
      expect.objectContaining({ doctorId: c.doctorId, feePaise: VISIT_FEE, next: null }),
      expect.objectContaining({ doctorId: c.doctor2Id, feePaise: null, next: null }),
    ]);
    await put(`visit-fees/${c.doctorId}`, c.admin, {
      feePaise: 40_000,
      effectiveFrom: '2026-12-01',
    }).expect(200);
    expect((await setup())[0]).toMatchObject({
      feePaise: VISIT_FEE,
      next: { feePaise: 40_000, effectiveFrom: '2026-12-01' },
    });
    const body = { feePaise: 100, effectiveFrom: '2026-11-24' };
    for (const token of [c.reception, c.nurse, c.doctor]) {
      await put(`visit-fees/${c.doctorId}`, token, body).expect(403);
    }
    await put(`visit-fees/${c.doctorId}`, c.admin, { ...body, effectiveFrom: '2026-11-23' }).expect(
      400,
    );
    for (const feePaise of [-1, 1.5, '100']) {
      await put(`visit-fees/${c.doctorId}`, c.admin, { ...body, feePaise }).expect(400);
    }
    await put('visit-fees/not-a-doctor', c.admin, body).expect(404);
    const line = await owner.auditLog.findFirstOrThrow({
      where: { tenantId: c.h.tenant, action: 'IPD_VISIT_FEE_UPDATE', result: 'SUCCESS' },
    });
    expect(JSON.stringify(line.metadata)).toBe('{}');
  });

  it('takes entries from who writes the tally, and refuses what cannot be charged', async () => {
    const c = await hospital('TB');
    const a = await admit(c, 2);
    const lab = await item(c, 'UNPRICED', null);
    const path = `admissions/${a.id}/tally`;
    for (const token of [c.reception, c.reader, c.doctor, c.nobody]) {
      await post(path, token, entry(c)).expect(403);
    }
    const refused: [object, string, string][] = [
      [{ date: '2026-11-25' }, 'date', 'DATE_IN_FUTURE'],
      [{ date: '2026-11-21' }, 'date', 'BEFORE_ADMISSION'],
      [{ doctorId: 'not-a-doctor' }, 'doctorId', 'DOCTOR_NOT_HERE'],
      [{ chargeItemId: c.ecg }, 'chargeItemId', 'CHOICE_INVALID'],
      [{ kind: 'PROCEDURE' }, 'chargeItemId', 'REQUIRED'],
      [{ kind: 'PROCEDURE', chargeItemId: lab }, 'chargeItemId', 'PROCEDURE_UNKNOWN'],
      [{ quantity: 0 }, 'quantity', 'OUT_OF_RANGE'],
    ];
    for (const [extra, field, reason] of refused) {
      const res = await post(path, c.nurse, entry(c, extra)).expect(400);
      expect(res.body).toMatchObject({ field, reason });
    }
    expect((await get('procedures', c.nurse).expect(200)).body.items).toEqual([
      { id: c.ecg, name: 'ECG', group: 'PROCEDURE' },
    ]);
    expect((await get('procedures', c.admin).expect(200)).body.items[0]).toMatchObject({
      pricePaise: ECG,
    });
    const body = entry(c);
    const [first, again] = await Promise.all([
      post(path, c.nurse, body),
      post(path, c.nurse, body),
    ]);
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body).toEqual(first.body);
    const changed = await post(path, c.nurse, { ...body, quantity: 2 }).expect(409);
    expect(changed.body.reason).toBe('REQUEST_KEY_REUSED');
    expect(await owner.ipdTallyEntry.count({ where: { admissionId: a.id } })).toBe(1);
  });

  it("charges only what the entry's own doctor signed, at the fee and price of the day", async () => {
    const c = await hospital('TC');
    const a = await admit(c, 2);
    const visit = await add(c, a.id);
    const ecg = await add(c, a.id, procedure(c, 2));

    const before = await tally(c, a.id);
    expect(before.entries).toEqual([
      expect.objectContaining({
        id: visit,
        signed: null,
        canSign: false,
        amountPaise: VISIT_FEE,
        doctorName: 'Dr. Prakash Rao',
      }),
      expect.objectContaining({ id: ecg, itemName: 'ECG', amountPaise: 2 * ECG }),
    ]);
    // no money for who may not see charges
    const asNurse = await tally(c, a.id, c.nurse);
    expect(asNurse.entries.every((e: object) => !('amountPaise' in e))).toBe(true);
    expect(
      (await tally(c, a.id, c.doctor)).entries.map((e: { canSign: boolean }) => e.canSign),
    ).toEqual([true, true]);
    expect((await account(c, a.id)).unsigned).toHaveLength(2);
    expect(await tallyCharges(a.id)).toEqual([]);

    const other = await sign(c, [visit], c.doctor2).expect(409);
    expect(other.body.reason).toBe('NOT_YOUR_ENTRY');
    const noProfile = await sign(c, [visit], c.admin).expect(409);
    expect(noProfile.body.reason).toBe('NO_DOCTOR_PROFILE');
    for (const token of [c.nurse, c.reception, c.reader]) {
      await sign(c, [visit], token).expect(403);
    }

    expect((await sign(c, [visit, ecg]).expect(200)).body).toEqual({ signed: 2 });
    expect(await tallyCharges(a.id)).toEqual([
      expect.objectContaining({
        kind: 'CONSULTANT_VISIT',
        quantity: 1,
        amountPaise: VISIT_FEE,
        tallyEntryId: visit,
        descriptionSnapshot: 'Dr. Prakash Rao',
      }),
      expect.objectContaining({
        kind: 'PROCEDURE',
        quantity: 2,
        amountPaise: 2 * ECG,
        descriptionSnapshot: 'ECG',
      }),
    ]);
    const acc = await account(c, a.id);
    expect(acc.unsigned).toEqual([]);
    expect(acc.charges.filter((x: { source: string }) => x.source === 'TALLY')).toHaveLength(2);
    // signing again does nothing more
    expect((await sign(c, [visit, ecg]).expect(200)).body).toEqual({ signed: 0 });
    expect(await tallyCharges(a.id)).toHaveLength(2);
    const lines = await owner.auditLog.findMany({
      where: { tenantId: c.h.tenant, action: 'IPD_TALLY_SIGN_UPDATE', result: 'SUCCESS' },
    });
    expect(lines[0]).toMatchObject({ entityLabel: a.ipNumber, metadata: { entries: 2 } });
  });

  it('signs all or nothing, and once when two clicks come together', async () => {
    const c = await hospital('TD');
    const a = await admit(c, 2);
    const visit = await add(c, a.id);
    const unpriced = await add(c, a.id, { doctorId: c.doctor2Id });
    const none = await sign(c, [unpriced], c.doctor2).expect(409);
    expect(none.body.reason).toBe('NO_VISIT_FEE');
    // a fee of zero could never be charged, and a fee from a later day is not charged early
    await put(`visit-fees/${c.doctor2Id}`, c.admin, {
      feePaise: 0,
      effectiveFrom: '2026-11-24',
    }).expect(400);
    await put(`visit-fees/${c.doctor2Id}`, c.admin, {
      feePaise: 90_000,
      effectiveFrom: '2026-12-01',
    }).expect(200);
    const early = await sign(c, [unpriced], c.doctor2).expect(409);
    expect(early.body.reason).toBe('NO_VISIT_FEE');
    // one of two entries of the same doctor cannot be charged: neither is signed
    const free = await item(c, 'FREE', 100);
    const nothing = await add(c, a.id, { kind: 'PROCEDURE', chargeItemId: free });
    await owner.chargeItemPrice.create({
      data: {
        tenantId: c.h.tenant,
        chargeItemId: free,
        amountPaise: 0,
        effectiveFrom: new Date('2026-02-01'),
        createdBy: c.receptionId,
      },
    });
    const gone = await post(`admissions/${a.id}/tally`, c.nurse, {
      ...entry(c),
      kind: 'PROCEDURE',
      chargeItemId: free,
    }).expect(400);
    expect(gone.body.reason).toBe('PROCEDURE_UNKNOWN');
    await sign(c, [visit, nothing]).expect(409);
    expect(await owner.ipdTallySignature.count({ where: { admissionId: a.id } })).toBe(0);
    expect(await tallyCharges(a.id)).toEqual([]);

    const two = await Promise.all([sign(c, [visit]), sign(c, [visit])]);
    expect(two.map((r) => r.status)).toEqual([200, 200]);
    expect(two.map((r) => r.body.signed).sort()).toEqual([0, 1]);
    expect(await tallyCharges(a.id)).toHaveLength(1);
  });

  it('withdraws an unsigned entry, and takes a signed one off only when the reversal is signed', async () => {
    const c = await hospital('TE');
    const a = await admit(c, 2);
    const wrong = await add(c, a.id);
    await reverse(c, wrong, c.doctor).expect(403);
    await reverse(c, wrong).expect(201);
    const gone = await sign(c, [wrong]).expect(409);
    expect(gone.body.reason).toBe('ENTRY_WITHDRAWN');
    expect((await account(c, a.id)).unsigned).toEqual([]);

    const visit = await add(c, a.id);
    await sign(c, [visit]).expect(200);
    const back = (await reverse(c, visit).expect(201)).body.id as string;
    // still charged until the doctor signs the reversal
    expect(await tallyCharges(a.id)).toHaveLength(1);
    expect((await account(c, a.id)).unsigned).toEqual([
      expect.objectContaining({ id: back, reversal: true }),
    ]);
    const twice = await reverse(c, visit).expect(409);
    expect(twice.body.reason).toBe('ALREADY_REVERSED');
    const chain = await reverse(c, back).expect(409);
    expect(chain.body.reason).toBe('NOT_REVERSIBLE');
    await sign(c, [back]).expect(200);
    const rows = await tallyCharges(a.id);
    expect(rows.map((r) => [r.entryType, r.amountPaise, r.reason])).toEqual([
      ['CHARGE', VISIT_FEE, null],
      ['REVERSAL', VISIT_FEE, 'Written twice'],
    ]);
    const acc = await account(c, a.id);
    expect(acc.unsigned).toEqual([]);
    expect(
      acc.charges.filter(
        (x: { source: string; reversed: unknown }) => x.source === 'TALLY' && !x.reversed,
      ),
    ).toEqual([]);
  });

  it('never takes a tally charge back by hand, nor below the discounts', async () => {
    const c = await hospital('TF');
    const a = await admit(c, 0);
    const visit = await add(c, a.id, { date: '2026-11-24' });
    await sign(c, [visit]).expect(200);
    const charge = (await tallyCharges(a.id))[0]!;
    const byHand = await post(`charges/${charge.id}/reverse`, c.admin, {
      reason: 'No',
      idempotencyKey: key(),
    }).expect(409);
    expect(byHand.body.reason).toBe('TALLY_CHARGE');
    await post(`admissions/${a.id}/discounts`, c.admin, {
      amountPaise: VISIT_FEE,
      reason: 'Waived',
      idempotencyKey: key(),
    }).expect(201);
    const back = (await reverse(c, visit).expect(201)).body.id as string;
    const refused = await sign(c, [back]).expect(409);
    expect(refused.body.reason).toBe('DISCOUNT_ABOVE_CHARGES');
    expect(await tallyCharges(a.id)).toHaveLength(1);
  });

  it('signs a take back and its replacement together while a discount stands on the old one', async () => {
    const c = await hospital('TK');
    const a = await admit(c, 0);
    const wrong = await add(c, a.id, { date: '2026-11-24' });
    await sign(c, [wrong]).expect(200);
    await post(`admissions/${a.id}/discounts`, c.admin, {
      amountPaise: VISIT_FEE,
      reason: 'Waived',
      idempotencyKey: key(),
    }).expect(201);
    const back = (await reverse(c, wrong).expect(201)).body.id as string;
    const right = await add(c, a.id, { date: '2026-11-24', quantity: 2 });
    expect((await sign(c, [back, right]).expect(200)).body).toEqual({ signed: 2 });
    expect((await account(c, a.id)).chargesPaise).toBeGreaterThanOrEqual(2 * VISIT_FEE);
  });

  it('keeps the cancel and the admission time in line with the tally', async () => {
    const c = await hospital('TG');
    const a = await admit(c, 3);
    await add(c, a.id, { date: '2026-11-21' });
    const early = await post(`admissions/${a.id}/admitted-time`, c.admin, {
      version: 0,
      at: '2026-11-22T06:00:00.000Z',
      reason: 'Came later',
    }).expect(400);
    expect(early.body.reason).toBe('TALLY_BEFORE_TIME');

    // unsigned entries do not stop a cancel, and can never be signed after it
    const b = await admit(c, 0, 1);
    const waiting = await add(c, b.id, { date: '2026-11-24' });
    await post(`admissions/${b.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    const late = await sign(c, [waiting]).expect(409);
    expect(late.body.reason).toBe('ADMISSION_CANCELLED');

    // a signed one is a charge, which stops it
    const d = await admit(c, 0, 2);
    await sign(c, [await add(c, d.id, { date: '2026-11-24' })]).expect(200);
    const stopped = await post(`admissions/${d.id}/cancel`, c.admin, { reason: 'Error' }).expect(
      409,
    );
    expect(stopped.body.reason).toBe('HAS_CHARGES');
  });

  it("lists the doctor's own unsigned entries by patient and day, in their branch and hospital", async () => {
    const c = await hospital('TH');
    const stranger = await hospital('TI');
    const a = await admit(c, 2);
    const first = await add(c, a.id);
    const second = await add(c, a.id, procedure(c));
    await add(c, a.id, { doctorId: c.doctor2Id, date: '2026-11-22' });
    const mine = (await get('tally/unsigned', c.doctor).expect(200)).body;
    expect(mine).toEqual({
      doctor: true,
      days: [
        {
          admissionId: a.id,
          ipNumber: a.ipNumber,
          patientName: expect.stringContaining('Ramesh'),
          bed: expect.objectContaining({ wardName: 'G1', bedNo: 1 }),
          date: '2026-11-23',
          entries: [
            {
              id: first,
              kind: 'VISIT',
              itemName: null,
              quantity: 1,
              reversal: false,
              reason: null,
            },
            {
              id: second,
              kind: 'PROCEDURE',
              itemName: 'ECG',
              quantity: 1,
              reversal: false,
              reason: null,
            },
          ],
        },
      ],
    });
    expect((await get('tally/unsigned', c.admin).expect(200)).body).toEqual({
      doctor: false,
      days: [],
    });
    expect((await get('tally/unsigned', stranger.doctor).expect(200)).body.days).toEqual([]);
    for (const token of [c.nurse, c.reception]) {
      await get('tally/unsigned', token).expect(403);
    }
    await sign(c, [first], stranger.doctor).expect(404);
    await get(`admissions/${a.id}/tally`, stranger.reception).expect(404);
    await get(`admissions/${a.id}/tally`, c.receptionEast).expect(404);
    await reverse(c, first, stranger.nurse).expect(404);
    await post(`admissions/${a.id}/tally`, stranger.nurse, entry(c)).expect(404);
  });

  it('says when a doctor has more unsigned entries than one list holds', async () => {
    const c = await hospital('TL');
    const a = await admit(c, 2);
    // one more than the 500 a list holds, written straight into the table
    await owner.ipdTallyEntry.createMany({
      data: Array.from({ length: 501 }, (_, i) => ({
        tenantId: c.h.tenant,
        branchId: c.h.main,
        admissionId: a.id,
        tallyDate: new Date('2026-11-23T00:00:00.000Z'),
        kind: 'VISIT' as const,
        doctorProfileId: c.doctorId,
        quantity: 1,
        idempotencyKey: `bulk-${i}-${a.id}`,
        createdBy: c.nurseId,
      })),
    });
    const list = (await get('tally/unsigned', c.doctor).expect(200)).body;
    expect(list.more).toBe(true);
    expect(list.days).toHaveLength(1);
    expect(list.days[0].entries).toHaveLength(500);
  });

  it('keeps another branch and people without the right away from the tally', async () => {
    const c = await hospital('TM');
    const stranger = await hospital('TN');
    const a = await admit(c, 2);
    const id = await add(c, a.id, { doctorId: c.doctor2Id });
    // someone who writes and signs, in the other branch, even as the doctor of the entry
    const east = await kit.person(c.h, 'east', [c.h.east], {
      permissions: ['ipd.tally.write', 'ipd.tally.sign', 'ipd.admissions.read'],
      scope: 'BRANCH',
    });
    await owner.doctorProfile.update({ where: { id: c.doctor2Id }, data: { userId: east.id } });
    const token = east.token(c.h.east);
    await post(`admissions/${a.id}/tally`, token, entry(c)).expect(404);
    await sign(c, [id], token).expect(404);
    await reverse(c, id, token).expect(404);
    await get(`admissions/${a.id}/tally`, token).expect(404);
    await get('procedures', c.reception).expect(403);
    await get(`admissions/${a.id}/tally`, c.nobody).expect(403);
    // a visit fee only for a doctor of this hospital
    await put(`visit-fees/${stranger.doctorId}`, c.admin, {
      feePaise: 100,
      effectiveFrom: '2026-11-24',
    }).expect(404);
    await put(`visit-fees/${c.doctorId}`, c.admin, {
      feePaise: 1_000_000_001,
      effectiveFrom: '2026-11-24',
    }).expect(400);
    await post(`admissions/${a.id}/tally`, c.nurse, entry(c, { quantity: 1001 })).expect(400);
    expect(await owner.ipdTallySignature.count({ where: { tenantId: c.h.tenant } })).toBe(0);
  });

  it('holds the rules in the database: the signer, the signature before a charge, no edits', async () => {
    const c = await hospital('TJ');
    const a = await admit(c, 2);
    const visit = await add(c, a.id);
    const scope = { tenantId: c.h.tenant, branchId: c.h.main, admissionId: a.id };
    await expect(
      owner.ipdTallySignature.create({
        data: { ...scope, tallyEntryId: visit, signedBy: c.adminId },
      }),
    ).rejects.toThrow(/own entries/);
    const unsignedCharge = owner.ipdCharge.create({
      data: {
        ...scope,
        entryType: 'CHARGE',
        kind: 'CONSULTANT_VISIT',
        source: 'TALLY',
        chargeDate: new Date('2026-11-23'),
        quantity: 1,
        unitPricePaise: 1,
        amountPaise: 1,
        descriptionSnapshot: 'x',
        tallyEntryId: visit,
        createdBy: c.adminId,
        createdAt: NOW,
      },
    });
    await expect(unsignedCharge).rejects.toThrow(/signed tally entry/);
    // a signed take back of one entry cannot take off the charge of another
    const kept = await add(c, a.id);
    const dropped = await add(c, a.id, { quantity: 2 });
    await sign(c, [kept, dropped]).expect(200);
    const back = (await reverse(c, dropped).expect(201)).body.id as string;
    const other = await owner.ipdCharge.findFirstOrThrow({ where: { tallyEntryId: kept } });
    await expect(
      owner.$transaction([
        owner.ipdTallySignature.create({
          data: { ...scope, tallyEntryId: back, signedBy: c.doctorUserId },
        }),
        owner.ipdCharge.create({
          data: {
            ...scope,
            entryType: 'REVERSAL',
            kind: other.kind,
            source: 'TALLY',
            chargeDate: other.chargeDate,
            quantity: other.quantity,
            unitPricePaise: other.unitPricePaise,
            amountPaise: other.amountPaise,
            descriptionSnapshot: 'x',
            tallyEntryId: dropped,
            reversesId: other.id,
            createdBy: c.adminId,
            createdAt: NOW,
          },
        }),
      ]),
    ).rejects.toThrow(/signed reversal/);
    await expect(
      owner.ipdTallyEntry.update({ where: { id: visit }, data: { quantity: 9 } }),
    ).rejects.toThrow(/append-only/);
    await expect(owner.ipdTallyEntry.delete({ where: { id: visit } })).rejects.toThrow();
    // a deposit changes nothing here: the tally is charged only by signatures
    await post(`admissions/${a.id}/deposits`, c.reception, deposit(100)).expect(201);
    expect(await tallyCharges(a.id)).toHaveLength(2);
  });

  const takeOff = (c: Cast, id: string, token = c.admin, body: object = {}) =>
    post(`tally/${id}/take-back`, token, {
      reason: 'Doctor has left',
      idempotencyKey: key(),
      ...body,
    });
  const signedVisit = async (c: Cast, admissionId: string, extra: object = {}) => {
    const id = await add(c, admissionId, extra);
    await sign(c, [id]).expect(200);
    return id;
  };

  it('lets an Admin take a charged entry off without its doctor, as its own reversal entry', async () => {
    const c = await hospital('TP');
    const a = await admit(c, 2);
    const visit = await signedVisit(c, a.id);
    const before = (await account(c, a.id)).chargesPaise as number;
    const asWritten = await owner.ipdTallyEntry.findUniqueOrThrow({ where: { id: visit } });
    expect((await tally(c, a.id, c.admin)).entries[0].canTakeBack).toBe(true);
    expect((await tally(c, a.id, c.nurse)).entries[0].canTakeBack).toBe(false);

    const res = await takeOff(c, visit).expect(200);
    const back = await owner.ipdTallyEntry.findUniqueOrThrow({
      where: { id: res.body.id },
      include: { signatures: true },
    });
    expect(back).toMatchObject({
      reversesId: visit,
      reason: 'Doctor has left',
      createdBy: c.adminId,
      signatures: [
        expect.objectContaining({ byAdmin: true, signedBy: c.adminId, reason: 'Doctor has left' }),
      ],
    });
    expect(await owner.ipdTallyEntry.findUniqueOrThrow({ where: { id: visit } })).toEqual(
      asWritten,
    );
    const rows = await tallyCharges(a.id);
    expect(rows.map((r) => [r.entryType, r.amountPaise, r.reason, r.createdBy])).toEqual([
      ['CHARGE', VISIT_FEE, null, c.doctorUserId],
      ['REVERSAL', VISIT_FEE, 'Doctor has left', c.adminId],
    ]);
    expect((await account(c, a.id)).chargesPaise).toBe(before - VISIT_FEE);

    const view = await tally(c, a.id, c.admin);
    expect(
      view.entries.map((e: { canTakeBack: boolean; canSign: boolean }) => [
        e.canTakeBack,
        e.canSign,
      ]),
    ).toEqual([
      [false, false],
      [false, false],
    ]);
    expect(view.entries.find((e: { reversesId: string }) => e.reversesId).signed).toMatchObject({
      byAdmin: true,
      reason: 'Doctor has left',
    });
    expect((await get('tally/unsigned', c.doctor).expect(200)).body.days).toEqual([]);
    // the log: who did it and the IP number, never the reason or an amount
    const line = await owner.auditLog.findFirstOrThrow({
      where: { tenantId: c.h.tenant, action: 'IPD_TALLY_ADMIN_REVERSE', result: 'SUCCESS' },
    });
    expect(line).toMatchObject({
      actorUserId: c.adminId,
      entityId: a.id,
      entityLabel: a.ipNumber,
    });
    expect(JSON.stringify(line.metadata)).toBe('{}');
  });

  it('completes a take back already written, without editing it, when its doctor cannot sign', async () => {
    const c = await hospital('TQ');
    const a = await admit(c, 2);
    const visit = await signedVisit(c, a.id);
    const back = (await reverse(c, visit).expect(201)).body.id as string;
    const written = await owner.ipdTallyEntry.findUniqueOrThrow({ where: { id: back } });
    expect((await tally(c, a.id, c.admin)).entries[0].canTakeBack).toBe(true);
    expect((await takeOff(c, visit).expect(200)).body).toEqual({ id: back });
    expect(await owner.ipdTallyEntry.findUniqueOrThrow({ where: { id: back } })).toEqual(written);
    expect(await owner.ipdTallyEntry.count({ where: { admissionId: a.id } })).toBe(2);
    expect((await tallyCharges(a.id)).map((r) => [r.entryType, r.reason])).toEqual([
      ['CHARGE', null],
      ['REVERSAL', 'Doctor has left'],
    ]);
    // the doctor comes back to it: nothing is left to sign and nothing more comes off
    expect((await sign(c, [back]).expect(200)).body).toEqual({ signed: 0 });
    expect(await tallyCharges(a.id)).toHaveLength(2);
  });

  it('keeps the Admin take back to who approves money, and to a charged entry of their branch', async () => {
    const c = await hospital('TR');
    const stranger = await hospital('TS');
    const a = await admit(c, 2);
    const waiting = await add(c, a.id);
    expect((await takeOff(c, waiting).expect(409)).body.reason).toBe('NOT_SIGNED');
    expect((await tally(c, a.id, c.admin)).entries[0].canTakeBack).toBe(false);
    const visit = await signedVisit(c, a.id);
    for (const token of [c.nurse, c.doctor, c.reception, c.reader, c.approver, c.nobody]) {
      await takeOff(c, visit, token).expect(403);
    }
    const east = await kit.person(c.h, 'eastboss', [c.h.east], {
      permissions: ['ipd.discounts.approve', 'ipd.charges.read'],
      scope: 'BRANCH',
    });
    await takeOff(c, visit, east.token(c.h.east)).expect(404);
    await takeOff(c, visit, stranger.admin).expect(404);
    for (const reason of [undefined, '', '   ', 'x'.repeat(161)]) {
      await takeOff(c, visit, c.admin, { reason }).expect(400);
    }
    await takeOff(c, visit, c.admin, { idempotencyKey: undefined }).expect(400);
    await takeOff(c, visit, c.admin, { amountPaise: 1 }).expect(400);
    expect(await tallyCharges(a.id)).toHaveLength(1);

    // what the doctor already took off stays as the doctor left it
    const other = await signedVisit(c, a.id);
    const signedBack = (await reverse(c, other).expect(201)).body.id as string;
    await sign(c, [signedBack]).expect(200);
    expect((await takeOff(c, other).expect(409)).body.reason).toBe('ALREADY_REVERSED');
    expect((await takeOff(c, signedBack).expect(409)).body.reason).toBe('NOT_REVERSIBLE');
  });

  it('leaves an approver who is the doctor of the entry to their own path, while they can sign', async () => {
    const c = await hospital('TX');
    const a = await admit(c, 2);
    // the Super Admin is also a doctor of the hospital
    const own = await owner.doctorProfile.create({
      data: { tenantId: c.h.tenant, userId: c.adminId, code: 'DR003', printedName: 'Dr. Asha Rao' },
    });
    await put(`visit-fees/${own.id}`, c.admin, {
      feePaise: VISIT_FEE,
      effectiveFrom: '2026-11-24',
    }).expect(200);
    const visit = await add(c, a.id, { doctorId: own.id });
    await sign(c, [visit], c.admin).expect(200);
    expect((await tally(c, a.id, c.admin)).entries[0].canTakeBack).toBe(false);
    expect((await takeOff(c, visit).expect(409)).body.reason).toBe('OWN_ENTRY');
    expect(await owner.ipdTallyEntry.count({ where: { admissionId: a.id } })).toBe(1);
    // another approver may, and so may they once they can no longer sign as that doctor
    const boss = await kit.person(c.h, 'boss', [c.h.main], {
      permissions: ['ipd.discounts.approve', 'ipd.charges.read'],
      scope: 'BRANCH',
    });
    const other = await tally(c, a.id, boss.token(c.h.main));
    expect(other.entries[0].canTakeBack).toBe(true);
    await owner.doctorProfile.update({ where: { id: own.id }, data: { active: false } });
    expect((await tally(c, a.id, c.admin)).entries[0].canTakeBack).toBe(true);
    await takeOff(c, visit).expect(200);
    expect(await tallyCharges(a.id)).toHaveLength(2);
  });

  it('does not strand an approving doctor who may sign but not write the tally', async () => {
    const c = await hospital('TY');
    const a = await admit(c, 2);
    const person = await kit.person(c.h, 'signer', [c.h.main], {
      permissions: [
        'ipd.discounts.approve',
        'ipd.tally.sign',
        'ipd.charges.read',
        'ipd.admissions.read',
      ],
      scope: 'BRANCH',
    });
    const token = person.token(c.h.main);
    const own = await owner.doctorProfile.create({
      data: {
        tenantId: c.h.tenant,
        userId: person.id,
        code: 'DR004',
        printedName: 'Dr. Ravi Shet',
      },
    });
    await put(`visit-fees/${own.id}`, c.admin, {
      feePaise: VISIT_FEE,
      effectiveFrom: '2026-11-24',
    }).expect(200);
    const first = await add(c, a.id, { doctorId: own.id });
    const second = await add(c, a.id, { doctorId: own.id });
    await sign(c, [first, second], token).expect(200);
    const offered = async () =>
      (await tally(c, a.id, token)).entries
        .filter((e: { reversesId: string | null }) => !e.reversesId)
        .map((e: { canTakeBack: boolean }) => e.canTakeBack);
    // nothing written and no right to write it: they cannot finish on their own path
    expect(await offered()).toEqual([true, true]);
    await takeOff(c, first, token).expect(200);
    // once someone has written the take back, signing it is theirs
    await reverse(c, second).expect(201);
    expect(await offered()).toEqual([false, false]);
    expect((await takeOff(c, second, token).expect(409)).body.reason).toBe('OWN_ENTRY');
  });

  it('writes nothing when the Admin take back would leave the discounts above the charges', async () => {
    const c = await hospital('TW');
    const a = await admit(c, 0);
    const only = await signedVisit(c, a.id, { date: '2026-11-24' });
    await post(`admissions/${a.id}/discounts`, c.admin, {
      amountPaise: VISIT_FEE,
      reason: 'Waived',
      idempotencyKey: key(),
    }).expect(201);
    expect((await takeOff(c, only).expect(409)).body.reason).toBe('DISCOUNT_ABOVE_CHARGES');
    expect(await owner.ipdTallyEntry.count({ where: { admissionId: a.id } })).toBe(1);
    expect(await owner.ipdTallySignature.count({ where: { admissionId: a.id } })).toBe(1);
    expect(await tallyCharges(a.id)).toHaveLength(1);
    // nor on an admission that is over
    const b = await admit(c, 0, 1);
    const late = await signedVisit(c, b.id, { date: '2026-11-24' });
    await owner.ipdAdmission.update({ where: { id: b.id }, data: { status: 'DISCHARGED' } });
    expect((await takeOff(c, late).expect(409)).body.reason).toBe('ADMISSION_CLOSED');
    expect((await tally(c, b.id, c.admin)).entries[0].canTakeBack).toBe(false);
  });

  it('takes a charge off once, whether the request repeats or two people act at once', async () => {
    const c = await hospital('TU');
    const a = await admit(c, 2);
    const visit = await signedVisit(c, a.id);
    const second = await signedVisit(c, a.id, { quantity: 2 });
    const body = { reason: 'Doctor has left', idempotencyKey: key() };
    const first = await takeOff(c, visit, c.admin, body).expect(200);
    expect((await takeOff(c, visit, c.admin, body).expect(200)).body).toEqual(first.body);
    const changed = await takeOff(c, visit, c.admin, { ...body, reason: 'Other' }).expect(409);
    expect(changed.body.reason).toBe('REQUEST_KEY_REUSED');
    expect((await takeOff(c, visit).expect(409)).body.reason).toBe('ALREADY_REVERSED');
    // a key used once cannot take another entry off
    const reused = await takeOff(c, second, c.admin, body).expect(409);
    expect(reused.body.reason).toBe('REQUEST_KEY_REUSED');

    const takenOff = (entryId: string) =>
      owner.ipdCharge.count({
        where: { admissionId: a.id, entryType: 'REVERSAL', tallyEntryId: entryId },
      });
    const reversalRows = (entryId: string) =>
      owner.ipdTallyEntry.count({ where: { reversesId: entryId } });
    for (let round = 0; round < 3; round += 1) {
      // the Admin while the doctor signs the written take back
      const one = await signedVisit(c, a.id);
      const pending = (await reverse(c, one).expect(201)).body.id as string;
      const [admin, doctor] = await Promise.all([takeOff(c, one), sign(c, [pending])]);
      expect([doctor.status, admin.status, admin.status === 200 ? 0 : 1]).toEqual([
        200,
        doctor.body.signed === 0 ? 200 : 409,
        doctor.body.signed,
      ]);
      expect(await takenOff(one)).toBe(1);
      // two Admin requests
      const two = await signedVisit(c, a.id);
      const both = await Promise.all([takeOff(c, two), takeOff(c, two)]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
      expect([await reversalRows(two), await takenOff(two)]).toEqual([1, 1]);
      // the Admin while a nurse writes the take back
      const three = await signedVisit(c, a.id);
      const [boss, nurse] = await Promise.all([takeOff(c, three), reverse(c, three)]);
      expect(boss.status).toBe(200);
      expect([201, 409]).toContain(nurse.status);
      expect([await reversalRows(three), await takenOff(three)]).toEqual([1, 1]);
    }
  });

  it('lets the database sign only a take back without its doctor, marked and with a reason', async () => {
    const c = await hospital('TV');
    const a = await admit(c, 2);
    const scope = { tenantId: c.h.tenant, branchId: c.h.main, admissionId: a.id };
    const marked = () => ({
      ...scope,
      signedBy: c.adminId,
      byAdmin: true,
      reason: 'Doctor has left',
      idempotencyKey: key(),
    });
    const signAs = (data: Parameters<typeof owner.ipdTallySignature.create>[0]['data']) =>
      owner.ipdTallySignature.create({ data });
    const visit = await add(c, a.id);
    await expect(signAs({ ...marked(), tallyEntryId: visit })).rejects.toThrow(/only a take back/);
    // a take back of something never signed has nothing to take back
    const spare = await add(c, a.id);
    const spareBack = (await reverse(c, spare).expect(201)).body.id as string;
    await expect(signAs({ ...marked(), tallyEntryId: spareBack })).rejects.toThrow(
      /nothing signed/,
    );
    await sign(c, [visit]).expect(200);
    const back = (await reverse(c, visit).expect(201)).body.id as string;
    const own = { ...scope, tallyEntryId: back };
    // without the mark, still only the doctor
    await expect(signAs({ ...own, signedBy: c.adminId })).rejects.toThrow(/own entries/);
    // the mark needs a reason and a key; a doctor's signature has neither
    await expect(signAs({ ...own, signedBy: c.adminId, byAdmin: true })).rejects.toThrow(
      /ipd_tally_signatures_admin_chk/,
    );
    await expect(signAs({ ...own, signedBy: c.doctorUserId, reason: 'x' })).rejects.toThrow(
      /ipd_tally_signatures_admin_chk/,
    );
    // marked and with a reason, together with the charge it takes off
    const charged = await owner.ipdCharge.findFirstOrThrow({ where: { tallyEntryId: visit } });
    const { id: chargeId, ...copy } = charged;
    await owner.$transaction([
      owner.ipdTallySignature.create({ data: { ...marked(), tallyEntryId: back } }),
      owner.ipdCharge.create({
        data: {
          ...copy,
          entryType: 'REVERSAL',
          reversesId: chargeId,
          reason: 'x',
          idempotencyKey: key(),
        },
      }),
    ]);
    await expect(
      owner.ipdTallySignature.updateMany({
        where: { tallyEntryId: back },
        data: { reason: 'Changed' },
      }),
    ).rejects.toThrow(/append-only/);
  });

  // ------------------------------------------------------------------ money guards step 5, by hand

  type Sql = [string, unknown[]];
  let rows = 0;
  const rowId = () => `byhand-${Date.now()}-${(rows += 1)}`;
  const signatureRow = (c: Cast, admissionId: string, entryId: string, by?: string): Sql => [
    `INSERT INTO ipd_tally_signatures (id, tenant_id, branch_id, admission_id, tally_entry_id, signed_by)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [rowId(), c.h.tenant, c.h.main, admissionId, entryId, by ?? c.doctorUserId],
  ];
  const entryRow = (c: Cast, admissionId: string): Sql => [
    `INSERT INTO ipd_tally_entries (id, tenant_id, branch_id, admission_id, tally_date, kind,
       doctor_profile_id, quantity, idempotency_key, created_by)
     VALUES ($1, $2, $3, $4, '2026-11-23', 'VISIT', $5, 1, $1, $6)`,
    [rowId(), c.h.tenant, c.h.main, admissionId, c.doctorId, c.nurseId],
  ];
  /** A take back of that entry, written by hand as the entry it takes back. */
  const reversalRow = (c: Cast, admissionId: string, entryId: string): [string, Sql] => {
    const id = rowId();
    return [
      id,
      [
        `INSERT INTO ipd_tally_entries (id, tenant_id, branch_id, admission_id, tally_date, kind,
           doctor_profile_id, quantity, reverses_id, reason, idempotency_key, created_by)
         VALUES ($1, $2, $3, $4, '2026-11-23', 'VISIT', $5, 1, $6, 'x', $1, $7)`,
        [id, c.h.tenant, c.h.main, admissionId, c.doctorId, entryId, c.nurseId],
      ],
    ];
  };
  const chargeRow = (c: Cast, admissionId: string, entryId: string): Sql => [
    `INSERT INTO ipd_charges (id, tenant_id, branch_id, admission_id, entry_type, kind, source, charge_date,
       quantity, unit_price_paise, amount_paise, description_snapshot, tally_entry_id, idempotency_key,
       created_by, created_at)
     VALUES ($1, $2, $3, $4, 'CHARGE', 'CONSULTANT_VISIT', 'TALLY', '2026-11-23', 1, $5, $5, 'x', $6, $1,
       $7, now())`,
    [rowId(), c.h.tenant, c.h.main, admissionId, VISIT_FEE, entryId, c.adminId],
  ];
  const discharge = (admissionId: string): Sql => [
    `UPDATE ipd_admissions SET status = 'DISCHARGED', updated_at = now() WHERE id = $1`,
    [admissionId],
  ];

  /** The owner and the application login, each on its own connection. */
  async function withLogins(run: (login: Client, who: string) => Promise<void>) {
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
  /** The statements in one transaction of that hospital; all or none. */
  async function byHand(login: Client, c: Cast, statements: Sql[], isolation = 'READ COMMITTED') {
    await login.query(`BEGIN ISOLATION LEVEL ${isolation}`);
    try {
      await login.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
      for (const [sql, params] of statements) await login.query(sql, params);
      await login.query('COMMIT');
    } catch (error) {
      await login.query('ROLLBACK');
      throw error;
    }
  }
  const written = async (admissionId: string) => [
    await owner.ipdTallyEntry.count({ where: { admissionId } }),
    await owner.ipdTallySignature.count({ where: { admissionId } }),
    await owner.ipdCharge.count({ where: { admissionId, source: 'TALLY' } }),
  ];

  it('never keeps a signature without its charge, nor a signed take back that leaves the charge', async () => {
    const c = await hospital('SA');
    const a = await admit(c, 2);
    const waiting = await add(c, a.id);
    const charged = await signedVisit(c, a.id);
    const back = (await reverse(c, charged).expect(201)).body.id as string;
    const kept = await written(a.id);
    await withLogins(async (login) => {
      await expect(byHand(login, c, [signatureRow(c, a.id, waiting)])).rejects.toThrow(
        /signature and its charge/,
      );
      await expect(byHand(login, c, [signatureRow(c, a.id, back)])).rejects.toThrow(
        /signature and its charge/,
      );
      expect(await written(a.id)).toEqual(kept);
    });
    // the pair written together is what a signature is
    await withLogins(async (login, who) => {
      if (who !== 'app') return;
      await byHand(login, c, [signatureRow(c, a.id, waiting), chargeRow(c, a.id, waiting)]);
    });
    expect((await tallyCharges(a.id)).filter((x) => x.tallyEntryId === waiting)).toHaveLength(1);
  });

  it('never keeps an entry and its take back both signed when the charge was never written', async () => {
    const c = await hospital('SE');
    const a = await admit(c, 2);
    const waiting = await add(c, a.id);
    const kept = await written(a.id);
    await withLogins(async (login) => {
      const [back, reversal] = reversalRow(c, a.id, waiting);
      // nothing is live, but the line was never charged, so it could still be charged later
      await expect(
        byHand(login, c, [signatureRow(c, a.id, waiting), reversal, signatureRow(c, a.id, back)]),
      ).rejects.toThrow(/signature and its charge/);
    });
    expect(await written(a.id)).toEqual(kept);
  });

  it('takes no tally entry, signature or tally charge on a discharged admission', async () => {
    const c = await hospital('SB');
    const a = await admit(c, 2);
    const waiting = await add(c, a.id);
    const kept = await written(a.id);
    await withLogins(async (login) => {
      // the discharge in the same transaction, so the signature passed its own check first
      await expect(
        byHand(login, c, [
          signatureRow(c, a.id, waiting),
          discharge(a.id),
          chargeRow(c, a.id, waiting),
        ]),
      ).rejects.toThrow(/discharged admission takes no tally charge/);
    });
    await owner.ipdAdmission.update({ where: { id: a.id }, data: { status: 'DISCHARGED' } });
    await withLogins(async (login) => {
      await expect(byHand(login, c, [entryRow(c, a.id)])).rejects.toThrow(
        /discharged admission takes no tally entry/,
      );
      await expect(byHand(login, c, [signatureRow(c, a.id, waiting)])).rejects.toThrow(
        /discharged admission takes no signature/,
      );
    });
    expect(await written(a.id)).toEqual(kept);
    // the application says it first, in its own words
    expect((await sign(c, [waiting]).expect(409)).body.reason).toBe('ADMISSION_CLOSED');
  });

  it('writes the tally only in a read committed transaction', async () => {
    const c = await hospital('SC');
    const a = await admit(c, 2);
    const waiting = await add(c, a.id);
    const kept = await written(a.id);
    await withLogins(async (login) => {
      for (const level of ['REPEATABLE READ', 'SERIALIZABLE']) {
        for (const statement of [
          entryRow(c, a.id),
          signatureRow(c, a.id, waiting),
          chargeRow(c, a.id, waiting),
        ]) {
          await expect(byHand(login, c, [statement], level)).rejects.toThrow(/read committed/);
        }
      }
    });
    expect(await written(a.id)).toEqual(kept);
  });

  it('makes a signature wait for a discharge at the same moment, and then refuses it', async () => {
    const c = await hospital('SD');
    const a = await admit(c, 2);
    const waiting = await add(c, a.id);
    const first = createPgClient('owner');
    const second = createPgClient('app');
    await first.connect();
    await second.connect();
    try {
      await first.query('BEGIN');
      await first.query(...discharge(a.id));
      const outcome = byHand(second, c, [
        signatureRow(c, a.id, waiting),
        chargeRow(c, a.id, waiting),
      ]).then(
        () => 'done',
        (error: Error) => error.message,
      );
      const soFar = await Promise.race([
        outcome,
        new Promise<string>((done) => setTimeout(() => done('waiting'), 700)),
      ]);
      await first.query('COMMIT');
      expect(soFar).toBe('waiting');
      expect(await outcome).toMatch(/discharged admission takes no signature/);
    } finally {
      await first.end();
      await second.end();
    }
    expect((await written(a.id)).slice(1)).toEqual([0, 0]);
  });
});
