import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit, type IpdCast } from '../../database/ipd-test-kit';

prepareTestEnv();

const NOW = new Date();
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(NOW);

/** The Billing module: what asks for it, per branch, and what must keep working without it. */
describe('Billing module (HTTP, hospigo_test)', () => {
  jest.setTimeout(240_000);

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
  let c: IpdCast;
  let books = '';

  const BILLING_READS = [
    '/opd/reports/filters',
    `/opd/reports/daily-collection?date=${TODAY}`,
    `/opd/reports/daily-collection.csv?date=${TODAY}`,
    `/opd/reports/daily-collection.xlsx?date=${TODAY}`,
    '/opd/consultation-bills',
    '/ipd/deposit-receipts',
  ];
  const get = (url: string, token: string) =>
    request(app.getHttpServer())
      .get(url)
      .set({ Authorization: `Bearer ${token}` });

  async function setBilling(branchId: string, on: boolean) {
    const mod = await owner.module.findUniqueOrThrow({ where: { code: 'BILLING' } });
    await owner.branchModule.update({
      where: {
        tenantId_branchId_moduleId: { tenantId: c.h.tenant, branchId, moduleId: mod.id },
      },
      data: { isActive: on },
    });
  }

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
    c = await ipd.hospital('BL');
    books = (
      await kit.person(c.h, 'books', [c.h.main], {
        permissions: [
          'opd.reports.read',
          'opd.billing.read',
          'ipd.admissions.read',
          'ipd.charges.read',
        ],
        scope: 'BRANCH',
      })
    ).token(c.h.main);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  it('opens every Billing read with the module on', async () => {
    for (const url of BILLING_READS) {
      await get(url, books).expect(200);
    }
  });

  it('refuses every Billing read with the module off, whatever rights and other modules', async () => {
    await setBilling(c.h.main, false);
    try {
      for (const url of BILLING_READS) {
        const res = await get(url, books).expect(403);
        expect([url, res.body.code, res.body.module]).toEqual([url, 'MODULE_OFF', 'BILLING']);
      }
    } finally {
      await setBilling(c.h.main, true);
    }
  });

  it('is refused the same way when the hospital itself restricts Billing for the branch', async () => {
    const restrict = async (on: boolean) => {
      const mod = await owner.module.findUniqueOrThrow({ where: { code: 'BILLING' } });
      await owner.branchModule.update({
        where: {
          tenantId_branchId_moduleId: {
            tenantId: c.h.tenant,
            branchId: c.h.main,
            moduleId: mod.id,
          },
        },
        data: { restrictedByHospital: on },
      });
    };
    await restrict(true);
    try {
      for (const url of BILLING_READS) {
        const res = await get(url, books).expect(403);
        expect([url, res.body.code, res.body.module]).toEqual([url, 'MODULE_OFF', 'BILLING']);
      }
    } finally {
      await restrict(false);
    }
    await get('/opd/reports/filters', books).expect(200);
  });

  it('gives no right of its own: with Billing on, a person without the right is still refused', async () => {
    const nobody = (
      await kit.person(c.h, 'plain', [c.h.main], {
        permissions: ['patients.registry.read'],
        scope: 'BRANCH',
      })
    ).token(c.h.main);
    for (const url of BILLING_READS) {
      await get(url, nobody).expect(403);
    }
  });

  it('is per branch: the combined and the named-branch report leave a branch without Billing out', async () => {
    const url = (extra: string) => `/opd/reports/daily-collection?date=${TODAY}${extra}`;
    const before = (await get(url('&branch=ALL'), c.admin).expect(200)).body;
    expect(before.branches.map((b: { code: string }) => b.code).sort()).toEqual(['EAST', 'MAIN']);
    await setBilling(c.h.east, false);
    try {
      const all = (await get(url('&branch=ALL'), c.admin).expect(200)).body;
      expect(all.branches.map((b: { code: string }) => b.code)).toEqual(['MAIN']);
      await get(url(`&branch=${c.h.east}`), c.admin).expect(403);
      const options = (await get('/opd/reports/filters', c.admin).expect(200)).body;
      expect(options.branches.map((b: { code: string }) => b.code)).toEqual(['MAIN']);
      expect(options.canAllBranches).toBe(false);
    } finally {
      await setBilling(c.h.east, true);
    }
  });

  it('leaves the screens outside Billing alone, and an OPD refund request can still be decided', async () => {
    const a = await ipd.admit(c, 0);
    const bill = await ipd.opdBill(c, a.patientId);
    await setBilling(c.h.main, false);
    try {
      const asked = await ipd
        .otherPost(`/opd/bills/${bill.billId}/refund-requests`, bill.desk, {
          idempotencyKey: ipd.key(),
          amountPaise: 100,
          reason: 'Paid twice by mistake',
        })
        .expect(201);
      await get('/opd/refund-requests', c.admin).expect(200);
      await get('/opd/refund-requests/pending-count', c.admin).expect(200);
      await ipd
        .otherPost(`/opd/refund-requests/${asked.body.request.id}/reject`, c.admin, {
          note: 'Not twice',
        })
        .expect(200);
      await get('/ipd/refund-requests', c.admin).expect(200);
      await get('/radiology/investigations/receipts', c.admin).expect(200);
    } finally {
      await setBilling(c.h.main, true);
    }
  });
});
