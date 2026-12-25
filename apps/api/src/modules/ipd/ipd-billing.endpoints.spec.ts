import type { INestApplication } from '@nestjs/common';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit } from '../../database/ipd-test-kit';

prepareTestEnv();

const NOW = new Date('2026-11-24T04:30:00Z');

describe('IPD billing type change after admission (hospigo_test)', () => {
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
  const { get, post, put, admit } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const body = (version: number, extra: object = {}) => ({
    version,
    insured: true,
    insurerName: 'Star Health',
    policyNumber: 'P-100',
    reason: 'Card brought in later',
    ...extra,
  });

  it('changes it with why, keeps the history and posts nothing', async () => {
    const c = await ipd.hospital('BA');
    const a = await admit(c, 2);
    const insurance = await kit.person(c.h, 'insure', [c.h.main], {
      permissions: ['ipd.insurance.manage', 'ipd.admissions.read'],
      scope: 'BRANCH',
    });
    const token = insurance.token(c.h.main);
    const charges = () => owner.ipdCharge.count({ where: { admissionId: a.id } });
    const before = await charges();
    await post(`admissions/${a.id}/billing`, token, body(0)).expect(200);
    const file = (await get(`admissions/${a.id}`, token).expect(200)).body;
    expect(file).toMatchObject({ insured: true, insurerName: 'Star Health', version: 1 });
    expect(file.changes[0]).toMatchObject({
      reason: 'Card brought in later',
      fields: expect.arrayContaining([{ field: 'insured', old: false, new: true }]),
    });
    expect(await charges()).toBe(before);
    const line = await owner.auditLog.findFirstOrThrow({
      where: { tenantId: c.h.tenant, action: 'IPD_BILLING_TYPE_CHANGE', result: 'SUCCESS' },
    });
    expect([line.entityLabel, line.metadata]).toEqual([
      a.ipNumber,
      { fields: ['insured', 'insurerName', 'policyNumber'] },
    ]);
    // back to self-pay clears the card; the old values stay in the history
    await post(`admissions/${a.id}/billing`, token, body(1, { insured: false })).expect(200);
    const after = (await get(`admissions/${a.id}`, token).expect(200)).body;
    expect(after).toMatchObject({ insured: false, insurerName: null, policyNumber: null });
    expect((await get(`admissions/${a.id}/account`, c.reception).expect(200)).body.insured).toBe(
      false,
    );
  });

  it('refuses it without the permission, a reason, a fresh screen or an open admission', async () => {
    const c = await ipd.hospital('BB');
    const a = await admit(c, 1);
    const path = `admissions/${a.id}/billing`;
    for (const token of [c.reception, c.nurse, c.doctor, c.nobody]) {
      await post(path, token, body(0)).expect(403);
    }
    expect((await post(path, c.admin, body(0, { reason: ' ' })).expect(400)).body.field).toBe(
      'reason',
    );
    expect((await post(path, c.admin, body(0, { insured: false })).expect(400)).body.reason).toBe(
      'NOTHING_TO_CHANGE',
    );
    expect((await post(path, c.admin, body(3)).expect(409)).body.reason).toBe('DETAILS_CHANGED');
    const file = (await get(`admissions/${a.id}`, c.reception).expect(200)).body;
    // Edit details is not another door: the reason cannot be skipped
    const refused = await put(`admissions/${a.id}/details`, c.reception, {
      version: 0,
      source: file.source,
      consultantId: file.consultantId,
      reason: file.reason,
      mlc: false,
      insured: true,
    }).expect(409);
    expect(refused.body.reason).toBe('BILLING_TYPE_ELSEWHERE');
    await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    expect((await post(path, c.admin, body(0)).expect(409)).body.reason).toBe(
      'ADMISSION_CANCELLED',
    );
  });
});
