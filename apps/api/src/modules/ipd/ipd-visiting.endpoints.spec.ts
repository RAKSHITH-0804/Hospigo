import { RequestMethod, type INestApplication } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer, Reflector } from '@nestjs/core';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma, createPgClient } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit, type IpdCast } from '../../database/ipd-test-kit';
import { VISITING_DOCTOR_ROUTE_KEY } from '../access/permission.decorators';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';

prepareTestEnv();

// 24 Nov 2026, 10:00 in Asia/Kolkata
const NOW = new Date('2026-11-24T04:30:00Z');
const STAFF_FEE = 30_000;
const FEE = 40_000;
const NAME = 'Dr. Kavya Nair (visiting)';

describe('IPD visiting doctor (hospigo_test)', () => {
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
  const { get, post, put, other, otherPost, key, account, deposit } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  async function hospital(label: string) {
    const c = await ipd.hospital(label);
    await put(`visit-fees/${c.doctorId}`, c.admin, {
      feePaise: STAFF_FEE,
      effectiveFrom: '2026-11-24',
    }).expect(200);
    return c;
  }

  let seq = 0;
  async function patient(c: IpdCast) {
    seq += 1;
    return (
      await owner.patient.create({
        data: {
          tenantId: c.h.tenant,
          uhid: `VD${seq}-${c.h.code}`.slice(0, 40),
          registeredBranchId: c.h.main,
          name: `Suresh Babu ${seq}`,
          gender: 'M',
          createdBy: c.receptionId,
        },
      })
    ).id;
  }

  const outsideDoctor = { name: 'Dr. Kavya Nair', phone: '+91 98765 43210', registrationNo: 'KA1' };
  const admitBody = (patientId: string, extra: object) => ({
    patientId,
    source: 'OUTSIDE_DOCTOR',
    reason: 'Observation',
    mlc: false,
    insured: false,
    idempotencyKey: key(),
    admittedAt: new Date(NOW.getTime() - 2 * 86_400_000).toISOString(),
    ...extra,
  });
  async function admit(c: IpdCast, consultant: object) {
    const res = await post(
      'admissions',
      c.reception,
      admitBody(await patient(c), consultant),
    ).expect(201);
    return res.body as { id: string; ipNumber: string };
  }

  /** An admission of a new outside doctor, and that doctor's id. */
  async function withOutside(c: IpdCast, extra: object = {}) {
    const a = await admit(c, { outsideDoctor: { ...outsideDoctor, ...extra } });
    const file = (await get(`admissions/${a.id}`, c.reception).expect(200)).body;
    return { ...a, doctorId: file.consultantId as string };
  }

  /** A login holding only the signing code, in both branches, linked by the Super Admin. */
  async function login(c: IpdCast, doctorId: string, link = true) {
    const person = await kit.person(c.h, 'visit', [c.h.main, c.h.east], {
      permissions: ['ipd.tally.sign'],
      scope: 'BRANCH',
    });
    if (link) {
      await post(`visiting-doctors/${doctorId}/login`, c.admin, { userId: person.id }).expect(200);
    }
    return { id: person.id, token: person.token(c.h.main) };
  }

  const entry = (doctorId: string, extra: object = {}) => ({
    date: '2026-11-23',
    kind: 'VISIT',
    doctorId,
    quantity: 1,
    idempotencyKey: key(),
    ...extra,
  });
  const add = async (c: IpdCast, admissionId: string, doctorId: string, extra: object = {}) =>
    (await post(`admissions/${admissionId}/tally`, c.nurse, entry(doctorId, extra)).expect(201))
      .body.id as string;
  const sign = (token: string, entryIds: string[]) => post('tally/sign', token, { entryIds });
  const tally = async (c: IpdCast, admissionId: string, token = c.reception) =>
    (await get(`admissions/${admissionId}/tally`, token).expect(200)).body;
  const setFee = (c: IpdCast, doctorId: string, token = c.admin) =>
    put(`visit-fees/${doctorId}`, token, { feePaise: FEE, effectiveFrom: '2026-11-24' });
  const change = (token: string, entryId: string, pricePaise: number, extra: object = {}) =>
    post(`tally/${entryId}/fee`, token, {
      pricePaise,
      previousPricePaise: FEE,
      reason: 'Agreed with the family',
      idempotencyKey: key(),
      ...extra,
    });
  const tallyCharges = async (admissionId: string) =>
    (
      await owner.ipdCharge.findMany({
        where: { admissionId, source: 'TALLY' },
        orderBy: [{ revision: 'asc' }, { entryType: 'asc' }],
      })
    ).map((r) => [r.entryType, r.revision, r.amountPaise]);
  /** A linked outside doctor with a fee, one admission and one written visit. */
  async function ready(label: string) {
    const c = await hospital(label);
    const a = await withOutside(c);
    await setFee(c, a.doctorId).expect(200);
    const visiting = await login(c, a.doctorId);
    const visit = await add(c, a.id, a.doctorId);
    return { c, a, visiting, visit };
  }

  // ------------------------------------------------------------------ consultant on admission

  it('admits with a new outside doctor, saved once, and shows him everywhere the consultant is read', async () => {
    const c = await hospital('VA');
    const body = admitBody(await patient(c), { outsideDoctor, bedId: c.beds[0] });
    const [first, again] = await Promise.all([
      post('admissions', c.reception, body),
      post('admissions', c.reception, body),
    ]);
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body).toEqual(first.body);
    const saved = await owner.ipdVisitingDoctor.findMany({ where: { tenantId: c.h.tenant } });
    expect(saved).toEqual([
      expect.objectContaining({
        name: 'Dr. Kavya Nair',
        phone: '9876543210',
        registrationNo: 'KA1',
      }),
    ]);
    const id = saved[0]!.id;
    const a = first.body as { id: string };

    const listed = (await get(`admissions?doctorId=${id}`, c.reception).expect(200)).body;
    expect(listed.items).toEqual([expect.objectContaining({ id: a.id, consultantName: NAME })]);
    expect((await get(`admissions?doctorId=${c.doctorId}`, c.reception)).body.items).toEqual([]);
    for (const path of [`admissions/${a.id}`, `admissions/${a.id}/slip`]) {
      expect((await get(path, c.reception).expect(200)).body).toMatchObject({
        consultantId: id,
        consultantName: NAME,
        consultantCannotSign: true,
      });
    }
    expect((await get('doctors', c.reception).expect(200)).body.items).toContainEqual({
      id,
      name: NAME,
      department: null,
      visiting: true,
      cannotSign: true,
    });
    // the other screens that read an admission's consultant
    for (const path of [
      `admissions/${a.id}/account`,
      `admissions/${a.id}/orders`,
      `admissions/${a.id}/order-items`,
      'bed-board',
      'dashboard',
    ]) {
      const token = path.endsWith('order-items') || path.endsWith('orders') ? c.admin : c.reception;
      await get(path, token).expect(200);
    }
    await post(`admissions/${a.id}/cancellation-requests`, c.reception, {
      reason: 'Entered twice',
      idempotencyKey: key(),
    }).expect(201);
    await post(`admissions/${a.id}/deposits`, c.reception, deposit(10_000)).expect(201);
    await get('cancellation-requests', c.admin).expect(200);
    await get('refund-requests', c.admin).expect(200);
    const line = await owner.auditLog.findFirstOrThrow({
      where: { tenantId: c.h.tenant, action: 'IPD_VISITING_DOCTOR_CREATE', result: 'SUCCESS' },
    });
    expect([line.metadata, line.entityLabel]).toEqual([{}, null]);
  });

  it('refuses a second active doctor on one phone number, offering the saved one, and bad boxes', async () => {
    const c = await hospital('VB');
    const a = await withOutside(c);
    const res = await post(
      'admissions',
      c.reception,
      admitBody(await patient(c), {
        outsideDoctor: { name: 'Other', phone: '09876543210' },
      }),
    ).expect(409);
    expect(res.body).toMatchObject({
      reason: 'VISITING_PHONE_TAKEN',
      doctorId: a.doctorId,
      doctorName: NAME,
    });
    const bad: [object, string][] = [
      [{ outsideDoctor: { name: '', phone: '9876500000' } }, 'outsideName'],
      [{ outsideDoctor: { name: 'X' } }, 'outsidePhone'],
      [{ outsideDoctor: { name: 'X', phone: 'none' } }, 'outsidePhone'],
      [{ outsideDoctor, consultantId: c.doctorId }, 'consultantId'],
      [{}, 'consultantId'],
    ];
    for (const [extra, field] of bad) {
      const refused = await post(
        'admissions',
        c.reception,
        admitBody(await patient(c), extra),
      ).expect(400);
      expect(refused.body.field).toBe(field);
    }
    expect(await owner.ipdVisitingDoctor.count({ where: { tenantId: c.h.tenant } })).toBe(1);
    await post('admissions', c.nurse, admitBody(await patient(c), { outsideDoctor })).expect(403);
  });

  it('saves one doctor when two admissions type the same new one at once', async () => {
    const c = await hospital('VR2');
    const bodies = await Promise.all(
      [1, 2].map(async () => admitBody(await patient(c), { outsideDoctor })),
    );
    const results = await Promise.all(bodies.map((b) => post('admissions', c.reception, b)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.reason).toBe('VISITING_PHONE_TAKEN');
    expect(await owner.ipdVisitingDoctor.count({ where: { tenantId: c.h.tenant } })).toBe(1);
  });

  it('changes the consultant both ways on Edit details, keeping the names in the history', async () => {
    const c = await hospital('VC');
    const a = await admit(c, { consultantId: c.doctorId });
    const details = (version: number, consultant: object) => ({
      version,
      source: 'OUTSIDE_DOCTOR',
      reason: 'Observation',
      referredBy: null,
      mlc: false,
      insured: false,
      ...consultant,
    });
    await put(`admissions/${a.id}/details`, c.reception, details(0, { outsideDoctor })).expect(200);
    const file = async () => (await get(`admissions/${a.id}`, c.reception).expect(200)).body;
    expect((await file()).consultantName).toBe(NAME);
    await put(
      `admissions/${a.id}/details`,
      c.reception,
      details(1, { consultantId: c.doctorId }),
    ).expect(200);
    const after = await file();
    expect(after.consultantId).toBe(c.doctorId);
    expect(after.changes.map((x: { fields: object[] }) => x.fields[0])).toEqual([
      { field: 'consultant', old: NAME, new: 'Dr. Prakash Rao' },
      { field: 'consultant', old: 'Dr. Prakash Rao', new: NAME },
    ]);
  });

  // ------------------------------------------------------------------ tally, fees and signing

  it('keeps his dated fee by branch, and leaves lines nobody can sign off the bill with a warning', async () => {
    const c = await hospital('VD');
    const a = await withOutside(c);
    const fees = async () => (await get('setup', c.admin).expect(200)).body.visitFees;
    expect((await fees()).at(-1)).toMatchObject({
      doctorId: a.doctorId,
      name: NAME,
      visiting: true,
      cannotSign: true,
      feePaise: null,
    });
    for (const token of [c.reception, c.nurse]) await setFee(c, a.doctorId, token).expect(403);
    await setFee(c, a.doctorId).expect(200);
    expect((await fees()).at(-1)).toMatchObject({ feePaise: FEE });

    const visit = await add(c, a.id, a.doctorId);
    expect((await tally(c, a.id)).entries).toEqual([
      expect.objectContaining({
        doctorId: a.doctorId,
        doctorName: NAME,
        cannotSign: true,
        amountPaise: FEE,
      }),
    ]);
    expect((await account(c, a.id)).unsigned).toEqual([
      expect.objectContaining({ doctorName: NAME, cannotSign: true }),
    ]);
    expect((await get('dashboard', c.admin).expect(200)).body).toMatchObject({
      tallyDaysToSign: 0,
      tallyDaysNoSigner: 1,
    });
    // no one else signs it, an Admin and a staff doctor included
    for (const token of [c.admin, c.doctor]) {
      expect((await sign(token, [visit])).status).not.toBe(200);
    }
    await login(c, a.doctorId);
    const admin = (await get('dashboard', c.admin).expect(200)).body;
    expect([admin.tallyDaysToSign, admin.tallyDaysNoSigner]).toEqual([1, undefined]);
    expect(await tallyCharges(a.id)).toEqual([]);
  });

  it('signs his visits in either branch, at the fee of the day, as the charge of that patient', async () => {
    const { c, a, visiting, visit } = await ready('VE');
    await sign(visiting.token, [visit]).expect(200);
    await sign(visiting.token, [visit]).expect(200);
    expect(await tallyCharges(a.id)).toEqual([['CHARGE', 1, FEE]]);
    const charge = await owner.ipdCharge.findFirstOrThrow({ where: { tallyEntryId: visit } });
    expect([charge.descriptionSnapshot, charge.createdBy]).toEqual([NAME, visiting.id]);
    const line = await owner.auditLog.findFirstOrThrow({
      where: { tenantId: c.h.tenant, action: 'IPD_TALLY_SIGN_UPDATE', actorUserId: visiting.id },
    });
    expect(JSON.stringify([line.metadata, line.entityLabel])).not.toContain('Kavya');
  });

  it('shows his login only his own patients and lines, and never an amount or a reason', async () => {
    const { c, a, visiting, visit } = await ready('VF');
    const others = await admit(c, { consultantId: c.doctorId });
    await add(c, others.id, c.doctorId);
    const staffLine = await add(c, a.id, c.doctorId);
    await sign(c.doctor, [staffLine]).expect(200);
    await change(c.admin, visit, 55_000).expect(200);

    const seen = await tally(c, a.id, visiting.token);
    expect(seen.entries.map((e: { id: string }) => e.id)).toEqual([visit]);
    expect(seen.entries[0]).toMatchObject({ mine: true, canSign: true });
    expect(JSON.stringify(seen)).not.toMatch(/Paise|Agreed with/);
    await get(`admissions/${others.id}/tally`, visiting.token).expect(404);
    const mine = (await get('tally/patients', visiting.token).expect(200)).body.items;
    expect(mine).toEqual([expect.objectContaining({ admissionId: a.id, consultant: true })]);
    const waiting = (await get('tally/unsigned', visiting.token).expect(200)).body;
    expect(waiting.days.map((d: { admissionId: string }) => d.admissionId)).toEqual([a.id]);
    // another's line is not found, not "not yours"
    const theirs = await add(c, others.id, c.doctorId, { date: '2026-11-24' });
    await sign(visiting.token, [theirs]).expect(404);
    // doctors and nurses see neither the amount nor why it changed
    for (const token of [c.nurse, c.doctor]) {
      expect(JSON.stringify(await tally(c, a.id, token))).not.toMatch(/Paise|Agreed with/);
    }
    // nothing changes for staff
    expect((await get('tally/patients', c.doctor).expect(200)).body.items).toEqual([]);
  });

  it('refuses his login on every other route of the application', async () => {
    const { c, visiting } = await ready('VG');
    const unlinked = await login(c, 'unused', false);
    const reflector = app.get(Reflector);
    const modules = app.get(ModulesContainer);
    const http = request(app.getHttpServer());
    const allowed: string[] = [];
    const reached: string[] = [];
    let refused = 0;
    for (const nestModule of modules.values()) {
      for (const wrapper of nestModule.controllers.values()) {
        const { instance, metatype } = wrapper;
        if (!instance || !metatype) continue;
        const base = String(Reflect.getMetadata(PATH_METADATA, metatype) ?? '');
        const proto = Object.getPrototypeOf(instance) as Record<string, unknown>;
        for (const name of Object.getOwnPropertyNames(proto)) {
          const handler = proto[name];
          if (name === 'constructor' || typeof handler !== 'function') continue;
          const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
          if (method === undefined) continue;
          const targets = [handler, metatype];
          if (reflector.getAllAndOverride(IS_PUBLIC_KEY, targets)) continue;
          const path = [base, String(Reflect.getMetadata(PATH_METADATA, handler) ?? '')]
            .join('/')
            .split('/')
            .filter(Boolean)
            .join('/');
          const route = `${RequestMethod[method]} ${path}`;
          if (reflector.getAllAndOverride(VISITING_DOCTOR_ROUTE_KEY, targets)) {
            allowed.push(route);
            continue;
          }
          const url = `/${path.replace(/:[A-Za-z]+/g, 'abcdefgh123')}`;
          const verb = RequestMethod[method].toLowerCase() as 'get' | 'post' | 'put' | 'delete';
          for (const token of [visiting.token, unlinked.token]) {
            const res = await http[verb](url).set({ Authorization: `Bearer ${token}` });
            // 401: a route of another kind of login (Indigo console, patient app)
            if (res.status !== 403 && res.status !== 401) reached.push(`${res.status} ${route}`);
          }
          refused += 1;
        }
      }
    }
    expect(reached).toEqual([]);
    expect(refused).toBeGreaterThan(200);
    expect(allowed.filter((r) => !/ (auth|account)\//.test(r)).sort()).toEqual([
      'GET ipd/admissions/:id/tally',
      'GET ipd/tally/patients',
      'GET ipd/tally/unsigned',
      'POST ipd/tally/sign',
    ]);
    await other('/auth/me', visiting.token).expect(200);
    // his own account is open to him (this kit's person has no password, which the account refuses itself)
    expect((await other('/account/me', visiting.token)).status).not.toBe(403);
    const me = (await other('/auth/me', visiting.token)).body;
    expect(JSON.stringify(me)).not.toContain('ipd.admissions.read');
    await other('/patients', visiting.token).expect(403);
    await other('/dashboard/summary', visiting.token).expect(403);
  });

  it('stays closed when another role is later added to the linked login, and cannot sign then', async () => {
    const { c, visiting, visit } = await ready('VH');
    const role = await owner.role.create({
      data: { tenantId: c.h.tenant, code: `EXTRA_${c.h.code}`.slice(0, 40), name: 'Extra' },
    });
    for (const code of ['ipd.admissions.read', 'ipd.charges.read', 'ipd.tally.write']) {
      const permission = await owner.permission.findUniqueOrThrow({ where: { code } });
      await owner.rolePermission.create({
        data: { tenantId: c.h.tenant, roleId: role.id, permissionId: permission.id },
      });
    }
    await owner.roleAssignment.create({
      data: {
        tenantId: c.h.tenant,
        userId: visiting.id,
        roleId: role.id,
        scopeType: 'HOSPITAL',
      },
    });
    await get('admissions', visiting.token).expect(403);
    const refused = await sign(visiting.token, [visit]).expect(409);
    expect(refused.body.reason).toBe('CANNOT_SIGN');
  });

  it('lets only the Super Admin link a fitting login, one to one, with a history of unlinking', async () => {
    const c = await hospital('VI');
    const a = await withOutside(c);
    const b = await withOutside(c, { name: 'Dr. Anil Shetty', phone: '9876500077' });
    const free = await login(c, a.doctorId, false);
    const path = `visiting-doctors/${a.doctorId}/login`;
    const branchAdmin = await kit.person(c.h, 'ba2', [c.h.main, c.h.east], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    for (const token of [branchAdmin.token(c.h.main), c.reception, c.doctor, free.token]) {
      await post(path, token, { userId: free.id }).expect(403);
      await post(`${path}/end`, token, { reason: 'x' }).expect(403);
    }
    for (const [userId, reason] of [
      [c.adminId, 'LOGIN_NOT_VISITING_ONLY'],
      [c.receptionId, 'LOGIN_NOT_VISITING_ONLY'],
      [c.doctorUserId, 'LOGIN_IS_STAFF_DOCTOR'],
    ]) {
      const res = await post(path, c.admin, { userId }).expect(409);
      expect(res.body.reason).toBe(reason);
    }
    const before = (await get('visiting-doctors', c.admin).expect(200)).body;
    expect(before).toMatchObject({ canEdit: true, canLink: true });
    expect(before.logins.map((l: { userId: string }) => l.userId)).toEqual([free.id]);
    const limited = (await get('visiting-doctors', branchAdmin.token(c.h.main)).expect(200)).body;
    expect([limited.canLink, limited.logins]).toEqual([false, []]);

    await post(path, c.admin, { userId: free.id }).expect(200);
    await post(path, c.admin, { userId: free.id }).expect(200);
    const second = await login(c, b.doctorId, false);
    expect((await post(path, c.admin, { userId: second.id }).expect(409)).body.reason).toBe(
      'ALREADY_LINKED',
    );
    expect(
      (await post(`visiting-doctors/${b.doctorId}/login`, c.admin, { userId: free.id }).expect(409))
        .body.reason,
    ).toBe('LOGIN_IN_USE');

    const visit = await add(c, a.id, a.doctorId);
    await setFee(c, a.doctorId).expect(200);
    await post(`${path}/end`, c.admin, {}).expect(400);
    await post(`${path}/end`, c.admin, { reason: 'Moved away' }).expect(200);
    await post(`${path}/end`, c.admin, { reason: 'Again' }).expect(409);
    // unlinked: still closed to the rest, and signs nothing
    await get('admissions', free.token).expect(403);
    expect((await sign(free.token, [visit])).status).not.toBe(200);
    await post(path, c.admin, { userId: second.id }).expect(200);
    await sign(second.token, [visit]).expect(200);
    const history = await owner.ipdVisitingLogin.findMany({
      where: { visitingDoctorId: a.doctorId },
      orderBy: { createdAt: 'asc' },
    });
    expect(history.map((h) => [h.userId, h.active, h.reason])).toEqual(
      expect.arrayContaining([
        [free.id, false, 'Moved away'],
        [second.id, true, null],
      ]),
    );
  });

  it('keeps linking to the Super Admin, whatever else a hospital-wide role holds', async () => {
    const c = await hospital('VSA');
    const a = await withOutside(c);
    const free = await login(c, a.doctorId, false);
    const role = await owner.role.create({
      data: { tenantId: c.h.tenant, code: `R_LINK_${c.h.code}`.slice(0, 40), name: 'Linker' },
    });
    const perms = await owner.permission.findMany({
      where: { code: { in: ['ipd.setup.write', 'role.write'] } },
    });
    expect(perms).toHaveLength(2);
    await owner.rolePermission.createMany({
      data: perms.map((p) => ({ tenantId: c.h.tenant, roleId: role.id, permissionId: p.id })),
    });
    const person = await kit.person(c.h, 'linker', [c.h.main, c.h.east], {
      roleId: role.id,
      scope: 'HOSPITAL',
    });
    const token = person.token(c.h.main);
    const path = `visiting-doctors/${a.doctorId}/login`;

    const seen = (await get('visiting-doctors', token).expect(200)).body;
    expect([seen.canEdit, seen.canLink, seen.logins]).toEqual([true, false, []]);
    await post(path, token, { userId: free.id }).expect(403);
    expect(await owner.ipdVisitingLogin.count({ where: { tenantId: c.h.tenant } })).toBe(0);
    await post(path, c.admin, { userId: free.id }).expect(200);
    await post(`${path}/end`, token, { reason: 'x' }).expect(403);
    expect(
      await owner.ipdVisitingLogin.count({ where: { tenantId: c.h.tenant, active: true } }),
    ).toBe(1);
  });

  it('switches him off and on only with the set-up right in every branch', async () => {
    const { c, a, visiting, visit } = await ready('VJ');
    const oneBranch = await kit.person(c.h, 'setup1', [c.h.main], {
      permissions: ['ipd.setup.write'],
      scope: 'BRANCH',
    });
    const path = `visiting-doctors/${a.doctorId}/active`;
    await post(path, oneBranch.token(c.h.main), { active: false }).expect(403);
    await post(path, c.admin, { active: false }).expect(200);
    expect((await sign(visiting.token, [visit]).expect(409)).body.reason).toBe('CANNOT_SIGN');
    // and reads nothing: no patient, no line, no file
    expect((await get('tally/patients', visiting.token).expect(200)).body.items).toEqual([]);
    expect((await get('tally/unsigned', visiting.token).expect(200)).body.days).toEqual([]);
    await get(`admissions/${a.id}/tally`, visiting.token).expect(404);
    expect(
      (await get('doctors', c.reception).expect(200)).body.items.map((d: { id: string }) => d.id),
    ).not.toContain(a.doctorId);
    await post(`admissions/${a.id}/tally`, c.nurse, entry(a.doctorId)).expect(400);
    // the admission keeps him
    expect((await get(`admissions/${a.id}`, c.reception).expect(200)).body.consultantName).toBe(
      NAME,
    );
    await post(path, c.admin, { active: true }).expect(200);
    await sign(visiting.token, [visit]).expect(200);
  });

  it('shows a visiting login no tally when it was never linked or has been unlinked', async () => {
    const { c, a, visiting } = await ready('VU');
    const others = await admit(c, { consultantId: c.doctorId });
    await add(c, others.id, c.doctorId);
    const never = await login(c, 'unused', false);
    for (const id of [a.id, others.id]) {
      await get(`admissions/${id}/tally`, never.token).expect(404);
    }
    await post(`visiting-doctors/${a.doctorId}/login/end`, c.admin, { reason: 'Left' }).expect(200);
    for (const id of [a.id, others.id]) {
      await get(`admissions/${id}/tally`, visiting.token).expect(404);
    }
    // staff read as before
    expect((await tally(c, a.id)).entries).toHaveLength(1);
  });

  // ------------------------------------------------------------------ one visit's amount

  it('refuses a change made from an amount that is no longer current', async () => {
    const { c, a, visiting, visit } = await ready('VS');
    const second = await kit.person(c.h, 'ba3', [c.h.main, c.h.east], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    await sign(visiting.token, [visit]).expect(200);
    // both had the file open at the fee
    const results = await Promise.all([
      change(c.admin, visit, 80_000),
      change(second.token(c.h.main), visit, 60_000),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.reason).toBe('AMOUNT_CHANGED');
    expect(await tallyCharges(a.id)).toHaveLength(3);
    expect(await owner.ipdVisitFeeOverride.count({ where: { tallyEntryId: visit } })).toBe(1);
    // the amount seen must be sent
    await change(c.admin, visit, 25_000, { previousPricePaise: undefined }).expect(400);
  });

  it('changes an unsigned visit, which the signature then posts', async () => {
    const { c, a, visiting, visit } = await ready('VK');
    await change(c.admin, visit, 25_000).expect(200);
    expect((await tally(c, a.id)).entries[0]).toMatchObject({
      amountPaise: 25_000,
      feeChange: { fromPaise: FEE, toPaise: 25_000, reason: 'Agreed with the family' },
    });
    expect(await tallyCharges(a.id)).toEqual([]);
    await sign(visiting.token, [visit]).expect(200);
    expect(await tallyCharges(a.id)).toEqual([['CHARGE', 1, 25_000]]);
  });

  it('changes a signed visit by reversal and a new charge, twice, then takes it back', async () => {
    const { c, a, visiting, visit } = await ready('VL');
    await sign(visiting.token, [visit]).expect(200);
    const body = {
      pricePaise: 55_000,
      previousPricePaise: FEE,
      reason: 'Night call',
      idempotencyKey: key(),
    };
    const [first, again] = await Promise.all([
      post(`tally/${visit}/fee`, c.admin, body),
      post(`tally/${visit}/fee`, c.admin, body),
    ]);
    expect([first.status, again.status]).toEqual([200, 200]);
    expect(again.body).toEqual(first.body);
    await post(`tally/${visit}/fee`, c.admin, { ...body, pricePaise: 1 }).expect(409);
    expect(await tallyCharges(a.id)).toEqual([
      ['CHARGE', 1, FEE],
      ['REVERSAL', 1, FEE],
      ['CHARGE', 2, 55_000],
    ]);
    await change(c.admin, visit, 30_000, { previousPricePaise: 55_000 }).expect(200);
    expect((await account(c, a.id)).postedPaise).toBeGreaterThanOrEqual(30_000);
    expect((await tally(c, a.id)).entries[0]).toMatchObject({
      amountPaise: 30_000,
      feeChange: { fromPaise: 55_000, toPaise: 30_000 },
    });
    // the signature stays the doctor's: no second one is asked for
    expect((await tally(c, a.id)).entries[0].signed.by).toBeTruthy();
    await post(`tally/${visit}/take-back`, c.admin, {
      reason: 'Not seen',
      idempotencyKey: key(),
    }).expect(200);
    expect((await tallyCharges(a.id)).at(-1)).toEqual(['REVERSAL', 3, 30_000]);
    const charges = await owner.ipdCharge.findMany({ where: { tallyEntryId: visit } });
    expect(
      charges.reduce((n, r) => n + (r.entryType === 'CHARGE' ? 1 : -1) * r.amountPaise, 0),
    ).toBe(0);
    await change(c.admin, visit, 10_000).expect(409);
    const lines = await owner.auditLog.findMany({
      where: { tenantId: c.h.tenant, action: 'IPD_VISIT_FEE_CHANGE', result: 'SUCCESS' },
    });
    expect(lines).toHaveLength(2);
    expect(JSON.stringify(lines.map((l) => [l.metadata, l.entityLabel]))).not.toMatch(
      /Night|55000|Kavya/,
    );
  });

  it('changes a visit of quantity 3 before and after signing, by the amount of one visit', async () => {
    const { c, a, visiting } = await ready('VQ3');
    const visit = await add(c, a.id, a.doctorId, { quantity: 3 });
    const line = async () =>
      (await tally(c, a.id)).entries.find((e: { id: string }) => e.id === visit);
    const rows = async () =>
      (
        await owner.ipdCharge.findMany({
          where: { tallyEntryId: visit },
          orderBy: [{ revision: 'asc' }, { entryType: 'asc' }],
        })
      ).map((r) => [r.entryType, r.revision, r.quantity, r.unitPricePaise, r.amountPaise]);

    await change(c.admin, visit, 25_000).expect(200);
    expect(await line()).toMatchObject({
      quantity: 3,
      amountPaise: 75_000,
      feeChange: { fromPaise: 3 * FEE, toPaise: 75_000 },
    });
    expect(await rows()).toEqual([]);
    await sign(visiting.token, [visit]).expect(200);
    expect(await rows()).toEqual([['CHARGE', 1, 3, 25_000, 75_000]]);

    await change(c.admin, visit, 55_000, { previousPricePaise: 25_000 }).expect(200);
    expect(await line()).toMatchObject({
      amountPaise: 165_000,
      feeChange: { fromPaise: 75_000, toPaise: 165_000 },
    });
    await post(`tally/${visit}/take-back`, c.admin, {
      reason: 'Not seen',
      idempotencyKey: key(),
    }).expect(200);
    expect(await rows()).toEqual([
      ['CHARGE', 1, 3, 25_000, 75_000],
      ['REVERSAL', 1, 3, 25_000, 75_000],
      ['CHARGE', 2, 3, 55_000, 165_000],
      ['REVERSAL', 2, 3, 55_000, 165_000],
    ]);
  });

  it('refuses a change that is not allowed: who, what, how much and when', async () => {
    const { c, a, visiting, visit } = await ready('VM');
    await sign(visiting.token, [visit]).expect(200);
    const branchStaff = [c.reception, c.nurse, c.doctor, visiting.token, c.nobody, c.approver];
    for (const token of branchStaff) await change(token, visit, 1_000).expect(403);
    for (const pricePaise of [0, -1, 1.5]) await change(c.admin, visit, pricePaise).expect(400);
    await change(c.admin, visit, 1_000, { reason: '' }).expect(400);
    expect((await change(c.admin, visit, FEE).expect(400)).body.reason).toBe('NOTHING_TO_CHANGE');
    const staff = await add(c, a.id, c.doctorId);
    expect((await change(c.admin, staff, 1_000).expect(409)).body.reason).toBe('STAFF_VISIT');
    // a lower amount may not leave the discounts above the charges
    const total = (await account(c, a.id)).chargesPaise as number;
    await post(`admissions/${a.id}/discounts`, c.admin, {
      amountPaise: total - 1_000,
      reason: 'Charity',
      idempotencyKey: key(),
    }).expect(201);
    expect((await change(c.admin, visit, 1_000).expect(409)).body.reason).toBe(
      'DISCOUNT_ABOVE_CHARGES',
    );
    expect(await tallyCharges(a.id)).toEqual([['CHARGE', 1, FEE]]);
    expect(await owner.ipdVisitFeeOverride.count({ where: { tenantId: c.h.tenant } })).toBe(0);
    await owner.ipdAdmission.update({ where: { id: a.id }, data: { status: 'DISCHARGED' } });
    expect((await change(c.admin, visit, 90_000).expect(409)).body.reason).toBe('ADMISSION_CLOSED');
    const elsewhere = await hospital('VN');
    await change(elsewhere.admin, visit, 1_000).expect(404);
  });

  /** A second database connection, holding a change that is not committed yet. */
  async function inFlight(statement: string, values: unknown[]) {
    const db = createPgClient('owner');
    await db.connect();
    await db.query('BEGIN');
    await db.query(statement, values);
    return {
      /** Waits until another connection of this database is held up by a lock (at most five seconds). */
      async somethingWaits() {
        for (let tries = 0; tries < 100; tries += 1) {
          const { rows } = await db.query(
            `SELECT 1 FROM pg_locks l JOIN pg_stat_activity s ON s.pid = l.pid
              WHERE NOT l.granted AND s.datname = current_database()`,
          );
          if (rows.length > 0) return;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw new Error('nothing waited for a lock');
      },
      async commit() {
        await db.query('COMMIT');
        await db.end();
      },
    };
  }

  it('refuses a signature that meets an unlink or a switch off still being written', async () => {
    for (const [label, statement] of [
      [
        'WA',
        `UPDATE ipd_visiting_logins SET active = false, ended_at = now(), ended_by = user_id,
           reason = 'Moved away' WHERE visiting_doctor_id = $1`,
      ],
      ['WB', 'UPDATE ipd_visiting_doctors SET active = false WHERE id = $1'],
    ] as const) {
      const { a, visiting, visit } = await ready(label);
      const other = await inFlight(statement, [a.doctorId]);
      // the API still sees the old rows; the database waits for the change before it lets the signature in
      const signing = sign(visiting.token, [visit]).then((r) => r);
      try {
        await other.somethingWaits();
      } finally {
        await other.commit();
      }
      expect((await signing).status).toBe(409);
      expect(await owner.ipdTallySignature.count({ where: { tallyEntryId: visit } })).toBe(0);
      expect(await tallyCharges(a.id)).toEqual([]);
    }
  });

  it('orders a signature before a role that is being added at the same moment, and refuses the next', async () => {
    const { c, a, visiting, visit } = await ready('WC');
    const second = await add(c, a.id, a.doctorId, { date: '2026-11-22' });
    const role = await owner.role.create({
      data: { tenantId: c.h.tenant, code: `LATE_${c.h.code}`.slice(0, 40), name: 'Late' },
    });
    const other = await inFlight(
      `INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_type, updated_at)
       VALUES ($1, $2, $3, $4, 'HOSPITAL', now())`,
      [`late-${a.id}`, c.h.tenant, visiting.id, role.id],
    );
    try {
      // not committed: the login still holds only the visiting role
      await sign(visiting.token, [visit]).expect(200);
    } finally {
      await other.commit();
    }
    expect((await sign(visiting.token, [second]).expect(409)).body.reason).toBe('CANNOT_SIGN');
  });

  it('keeps one result when a change meets a signature or a take back', async () => {
    for (const label of ['VO', 'VP']) {
      const { c, a, visiting, visit } = await ready(label);
      const [changed, signed] = await Promise.all([
        change(c.admin, visit, 25_000),
        sign(visiting.token, [visit]),
      ]);
      expect([changed.status, signed.status]).toEqual([200, 200]);
      const live = (await account(c, a.id)).charges.filter(
        (x: { source: string; reversed: unknown }) => x.source === 'TALLY' && !x.reversed,
      );
      expect(live.map((x: { amountPaise: number }) => x.amountPaise)).toEqual([25_000]);
    }
    const { c, a, visiting, visit } = await ready('VQ2');
    await sign(visiting.token, [visit]).expect(200);
    await Promise.all([
      change(c.admin, visit, 25_000),
      post(`tally/${visit}/take-back`, c.admin, { reason: 'Not seen', idempotencyKey: key() }),
    ]);
    const rows = await owner.ipdCharge.findMany({ where: { admissionId: a.id, source: 'TALLY' } });
    expect(rows.reduce((n, r) => n + (r.entryType === 'CHARGE' ? 1 : -1) * r.amountPaise, 0)).toBe(
      0,
    );
    await otherPost('/ipd/visiting-doctors', c.admin).expect(404);
  });
});
