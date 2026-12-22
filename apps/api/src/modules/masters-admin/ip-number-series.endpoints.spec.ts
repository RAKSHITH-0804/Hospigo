import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import {
  asHospital,
  createAppPrisma,
  createOwnerPrisma,
  createTenantDb,
} from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { IP_NUMBER_FORMAT, IP_RESET_DEFAULT, ipResetToStored } from '../numbering/ip-number';
import { NumberSeriesService } from '../numbering/number-series.service';

prepareTestEnv();

type Cast = { h: KitHospital; admin: string; branchAdmin: string; nobody: string };
type Item = {
  series: string;
  configured: boolean;
  editable: boolean;
  separator: string;
  width: number;
  resetRule: string;
  fyStartMonth: number;
  locked: boolean;
  lastNumber: string;
  next: string;
};

const IP = 'IP_ADMISSION';
// 24 Nov 2026, 10:00 in Asia/Kolkata
const NOW = new Date('2026-11-24T04:30:00Z');

describe('IP numbers (hospigo_test)', () => {
  jest.setTimeout(90_000);

  const owner = createOwnerPrisma();
  const appDb = createAppPrisma();
  const tenantDb = createTenantDb(appDb);
  const clock = new FakeClock(NOW);
  const numbers = new NumberSeriesService(clock);
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  let ipdModuleId: string;
  let made = 0;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  /** A hospital with the Inpatient module on (unless asked off) and its IP series as the starter makes it. */
  async function hospital(options: { ipdOn?: boolean } = {}): Promise<Cast> {
    made += 1;
    const h = await kit.hospital(`IP${made}`);
    if (options.ipdOn !== false) {
      await owner.hospitalModuleSubscription.create({
        data: { tenantId: h.tenant, moduleId: ipdModuleId },
      });
      for (const branchId of [h.main, h.east]) {
        await owner.branchModule.create({
          data: { tenantId: h.tenant, branchId, moduleId: ipdModuleId, enabledByIndigo: true },
        });
      }
    }
    await owner.numberSeriesSettings.create({
      data: {
        tenantId: h.tenant,
        series: IP,
        format: IP_NUMBER_FORMAT as unknown as object,
        ...ipResetToStored(IP_RESET_DEFAULT),
      },
    });
    const cast = await kit.cast(h);
    return { h, admin: cast.admin, branchAdmin: cast.branchAdmin, nobody: cast.nobody };
  }

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
    const ipd = await owner.module.upsert({
      where: { code: 'IPD' },
      create: { code: 'IPD', name: 'Inpatient' },
      update: { isActive: true },
    });
    ipdModuleId = ipd.id;
  });

  afterAll(async () => {
    await app.close();
    await appDb.$disconnect();
    await owner.$disconnect();
  });

  const items = async (token: string) =>
    (await http().get('/settings/number-series').set(auth(token)).expect(200)).body.items as Item[];
  const ipRow = async (c: Cast) => (await items(c.admin)).find((i) => i.series === IP)!;
  const put = (token: string, body: unknown) =>
    http()
      .put(`/settings/number-series/${IP}`)
      .set(auth(token))
      .send(body as object);
  const start = (token: string, body: unknown) =>
    http()
      .put(`/settings/number-series/${IP}/start-number`)
      .set(auth(token))
      .send(body as object);

  /** One IP number given the way an admission will take it: inside the hospital's own transaction. */
  const allocate = (c: Cast, at: string | Date = NOW) =>
    asHospital(c.h.tenant, () =>
      tenantDb.withTenant((tx) =>
        numbers.allocate({ tenantId: c.h.tenant, series: IP, tx, now: new Date(at) }),
      ),
    );
  const nextNumber = async (c: Cast, at?: string | Date) => (await allocate(c, at)).formatted;

  // ------------------------------------------------------------------ permissions

  it('the Super Admin and Admin roles of a hospital receive all 20 IPD codes', async () => {
    const c = await hospital();
    for (const roleId of [c.h.superAdminRoleId, c.h.branchAdminRoleId]) {
      const held = await owner.rolePermission.count({
        where: {
          tenantId: c.h.tenant,
          roleId,
          isActive: true,
          permission: { code: { startsWith: 'ipd.' } },
        },
      });
      expect(held).toBe(20);
    }
  });

  it('is listed and changed only with ipd.setup.write, and only where the Inpatient module is on', async () => {
    const on = await hospital();
    // every other series permission, but not the Inpatient set-up one
    const billsOnly = await kit.person(on.h, 'bills', [on.h.main, on.h.east], {
      permissions: ['opd.settings.write'],
      scope: 'BRANCH',
    });
    // the Inpatient set-up permission for one branch is not enough: the numbers are the whole hospital's
    const oneBranch = await kit.person(on.h, 'onebranch', [on.h.main], {
      permissions: ['opd.settings.write', 'ipd.setup.write'],
      scope: 'BRANCH',
    });
    expect((await items(on.admin)).map((i) => i.series)).toEqual(['BILL', 'RECEIPT', 'REFUND', IP]);
    const bills = billsOnly.token(on.h.main);
    expect((await items(bills)).map((i) => i.series)).toEqual(['BILL', 'RECEIPT', 'REFUND']);
    for (const token of [bills, oneBranch.token(on.h.main), on.branchAdmin, on.nobody]) {
      await put(token, { resetRule: 'NEVER' }).expect(403);
      await start(token, { startNumber: 9, reason: 'x' }).expect(403);
    }
    await http().put(`/settings/number-series/${IP}`).send({ resetRule: 'NEVER' }).expect(401);

    const off = await hospital({ ipdOn: false });
    expect((await items(off.admin)).map((i) => i.series)).toEqual(['BILL', 'RECEIPT', 'REFUND']);
    await put(off.admin, { resetRule: 'NEVER' }).expect(403);
    await start(off.admin, { startNumber: 9, reason: 'x' }).expect(403);
    expect(await owner.numberSeries.count({ where: { tenantId: off.h.tenant } })).toBe(0);
  });

  // ------------------------------------------------------------------ the format and the reset choice

  it('starts with the calendar year and shows the fixed format: year, slash, four digits', async () => {
    const c = await hospital();
    expect(await ipRow(c)).toMatchObject({
      configured: true,
      editable: false,
      separator: '/',
      width: 4,
      resetRule: 'CALENDAR_YEAR',
      fyStartMonth: 1,
      locked: false,
      lastNumber: '0',
      next: '2026/0001',
    });
  });

  it('takes only the reset choice; a format change or anything else is refused and changes nothing', async () => {
    const c = await hospital();
    const reason = async (body: unknown) =>
      (await put(c.admin, body).expect(400)).body.reason as string;
    expect(await reason({ resetRule: 'MONTHLY' })).toBe('RESET_INVALID');
    expect(await reason({ prefix: 'IP' })).toBe('UNKNOWN_FIELD');
    expect(await reason({ resetRule: 'NEVER', width: 6 })).toBe('UNKNOWN_FIELD');
    expect(await reason({ fyStartMonth: 7 })).toBe('UNKNOWN_FIELD');
    expect(await reason({})).toBe('NOTHING_TO_CHANGE');
    expect(await ipRow(c)).toMatchObject({ resetRule: 'CALENDAR_YEAR', next: '2026/0001' });
  });

  it('each reset choice is kept and shown, before the first number; the change is audited', async () => {
    const c = await hospital();
    const stored = () =>
      owner.numberSeriesSettings.findUniqueOrThrow({
        where: { tenantId_series: { tenantId: c.h.tenant, series: IP } },
      });
    expect((await put(c.admin, { resetRule: 'FINANCIAL_YEAR' }).expect(200)).body).toMatchObject({
      resetRule: 'FINANCIAL_YEAR',
      fyStartMonth: 4,
    });
    expect(await stored()).toMatchObject({ resetRule: 'FINANCIAL_YEAR', fyStartMonth: 4 });
    expect((await put(c.admin, { resetRule: 'NEVER' }).expect(200)).body.resetRule).toBe('NEVER');
    expect(await stored()).toMatchObject({ resetRule: 'NEVER' });
    expect((await put(c.admin, { resetRule: 'CALENDAR_YEAR' }).expect(200)).body).toMatchObject({
      resetRule: 'CALENDAR_YEAR',
      fyStartMonth: 1,
    });
    // the same choice again changes and records nothing
    await put(c.admin, { resetRule: 'CALENDAR_YEAR' }).expect(200);
    const audits = await owner.auditLog.findMany({
      where: { tenantId: c.h.tenant, action: 'NUMBER_SERIES_CHANGE' },
    });
    expect(audits).toHaveLength(3);
    expect(audits[0]!.metadata).toMatchObject({ series: IP, changed: ['resetRule'] });
  });

  // ------------------------------------------------------------------ the numbers

  it('calendar year: counts 2026/0001, 2026/0002 and starts again on 1 January (hospital time)', async () => {
    const c = await hospital();
    expect(await nextNumber(c)).toBe('2026/0001');
    // 31 Dec 2026, 23:59:59 in Asia/Kolkata
    expect(await nextNumber(c, '2026-12-31T18:29:59Z')).toBe('2026/0002');
    expect(await nextNumber(c, '2026-12-31T18:30:00Z')).toBe('2027/0001');
    expect(await nextNumber(c, '2027-04-01T06:00:00Z')).toBe('2027/0002');
  });

  it('financial year: starts again on 1 April and keeps its year over 1 January', async () => {
    const c = await hospital();
    await put(c.admin, { resetRule: 'FINANCIAL_YEAR' }).expect(200);
    expect(await nextNumber(c)).toBe('2026/0001');
    expect(await nextNumber(c, '2027-01-02T06:00:00Z')).toBe('2026/0002');
    // 31 Mar 2027, 23:59:59 and 1 Apr 2027, 00:00 in Asia/Kolkata
    expect(await nextNumber(c, '2027-03-31T18:29:59Z')).toBe('2026/0003');
    expect(await nextNumber(c, '2027-03-31T18:30:00Z')).toBe('2027/0001');
  });

  it('never: the count goes on across years; the year printed is the year of the admission', async () => {
    const c = await hospital();
    await put(c.admin, { resetRule: 'NEVER' }).expect(200);
    expect(await nextNumber(c)).toBe('2026/0001');
    expect(await nextNumber(c, '2027-02-10T06:00:00Z')).toBe('2027/0002');
    expect(await nextNumber(c, '2028-04-02T06:00:00Z')).toBe('2028/0003');
  });

  it('grows past four digits', async () => {
    const c = await hospital();
    await owner.numberSeries.create({
      data: { tenantId: c.h.tenant, series: IP, periodYear: 2026, lastNumber: BigInt(9999) },
    });
    expect(await nextNumber(c)).toBe('2026/10000');
  });

  it('a hospital moving from a paper register can set the next number, for example 2026/0409', async () => {
    const c = await hospital();
    const raised = await start(c.admin, {
      startNumber: 409,
      reason: 'Paper admission register',
    }).expect(200);
    expect(raised.body).toMatchObject({ locked: true, lastNumber: '408', next: '2026/0409' });
    expect(await nextNumber(c)).toBe('2026/0409');
    expect(
      (await start(c.admin, { startNumber: 100, reason: 'back' }).expect(409)).body.reason,
    ).toBe('NOT_RAISING');
  });

  it('60 numbers asked at the same moment are 60 different numbers with no gap', async () => {
    const c = await hospital();
    const given = await Promise.all(Array.from({ length: 60 }, () => allocate(c)));
    const running = given.map((g) => Number(g.number)).sort((a, b) => a - b);
    expect(new Set(given.map((g) => g.formatted)).size).toBe(60);
    expect(running).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
  });

  // ------------------------------------------------------------------ the lock

  it('after the first number the reset choice is locked, in the API and in the database', async () => {
    const c = await hospital();
    await nextNumber(c);
    expect(await ipRow(c)).toMatchObject({ locked: true, lastNumber: '1', next: '2026/0002' });
    for (const resetRule of ['NEVER', 'FINANCIAL_YEAR']) {
      expect((await put(c.admin, { resetRule }).expect(409)).body.reason).toBe('LOCKED_AFTER_USE');
    }
    await put(c.admin, { resetRule: 'CALENDAR_YEAR' }).expect(200);
    const where = { tenantId_series: { tenantId: c.h.tenant, series: IP } } as const;
    for (const data of [{ resetRule: 'NEVER' as const }, { fyStartMonth: 4 }]) {
      await expect(owner.numberSeriesSettings.update({ where, data })).rejects.toThrow(
        /cannot change after its first number/,
      );
    }
    // renaming the row to a series with no numbers would get round that guard: it is refused too
    const other = await hospital();
    await expect(
      owner.numberSeriesSettings.update({ where, data: { series: 'REFUND' } }),
    ).rejects.toThrow(/keeps its hospital and series/);
    await expect(
      owner.numberSeriesSettings.update({ where, data: { tenantId: other.h.tenant } }),
    ).rejects.toThrow(/keeps its hospital and series/);
  });

  it('a change that arrives while the first number is being given waits for it and is then refused', async () => {
    const c = await hospital();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let taken!: () => void;
    const given = new Promise<void>((resolve) => (taken = resolve));
    const admission = asHospital(c.h.tenant, () =>
      tenantDb.withTenant(async (tx) => {
        const number = await numbers.allocate({ tenantId: c.h.tenant, series: IP, tx });
        taken();
        await held; // the admission is not saved yet: its counter row is invisible to others
        return number.formatted;
      }),
    );
    await given;
    let answered = false;
    const change = put(c.admin, { resetRule: 'NEVER' }).then((res) => {
      answered = true;
      return res;
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(answered).toBe(false);
    release();
    expect(await admission).toBe('2026/0001');
    const res = await change;
    expect(res.status).toBe(409);
    expect(res.body.reason).toBe('LOCKED_AFTER_USE');
    expect((await ipRow(c)).resetRule).toBe('CALENDAR_YEAR');
  });

  // ------------------------------------------------------------------ one hospital never reaches another

  it('each hospital has its own count, and cannot read or change the IP series of another', async () => {
    const a = await hospital();
    const b = await hospital();
    expect(await nextNumber(a)).toBe('2026/0001');
    expect(await nextNumber(a)).toBe('2026/0002');
    expect(await nextNumber(b)).toBe('2026/0001');
    await put(b.admin, { resetRule: 'CALENDAR_YEAR' }).expect(200);
    await asHospital(a.h.tenant, () =>
      tenantDb.withTenant(async (tx) => {
        expect(
          await tx.numberSeriesSettings.findMany({ where: { tenantId: b.h.tenant } }),
        ).toHaveLength(0);
        expect(await tx.numberSeries.findMany({ where: { tenantId: b.h.tenant } })).toHaveLength(0);
        const touched = await tx.numberSeriesSettings.updateMany({
          where: { tenantId: b.h.tenant },
          data: { resetRule: 'NEVER' },
        });
        expect(touched.count).toBe(0);
      }),
    );
    // hospital A's allocation can never draw from B's series
    await expect(
      asHospital(a.h.tenant, () =>
        tenantDb.withTenant((tx) => numbers.allocate({ tenantId: b.h.tenant, series: IP, tx })),
      ),
    ).rejects.toThrow(/No number_series_settings/);
    expect(await nextNumber(b)).toBe('2026/0002');
  });

  it('a hospital whose series is not set up is told so', async () => {
    const c = await hospital();
    await owner.numberSeriesSettings.delete({
      where: { tenantId_series: { tenantId: c.h.tenant, series: IP } },
    });
    expect(await ipRow(c)).toMatchObject({
      configured: false,
      resetRule: 'CALENDAR_YEAR',
      width: 4,
      next: '',
    });
    expect((await put(c.admin, { resetRule: 'NEVER' }).expect(409)).body.reason).toBe(
      'NOT_CONFIGURED',
    );
    await expect(allocate(c)).rejects.toThrow(/No number_series_settings/);
  });
});
