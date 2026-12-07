import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../common/clock';
import { createOwnerPrisma } from './db-test.util';
import { bootApp, createKit, prepareTestEnv } from './hospital-test-kit';
import type { KitHospital } from './hospital-test-kit';
import { AuthRedisService } from '../modules/auth/auth-redis.service';
import {
  PHARMACIST_PERMISSIONS,
  PHARMACY_ADMIN_PERMISSIONS,
} from '../modules/pharmacy-stock/pharmacy-roles';
import { PHARMACY_MODULE_CODE } from '../modules/pharmacy-stock/pharmacy-stock.config';

/** The hospital day is 5 Dec 2026 (financial year 2026-27). */
export const BILLING_NOW = new Date('2026-12-04T20:00:00Z');
export const BILLING_TODAY = '2026-12-05';

export type BillingKit = Awaited<ReturnType<typeof bootBillingKit>>;

/**
 * Test kit of the Pharmacy billing specs (hospigo_test): two hospitals with Pharmacy switched on, and people:
 * admin (PharmacyAdmin set), pharmacist, receptionist (no Pharmacy code), nobody, adminB (other hospital), adminEast
 * (other branch of hospital A). Each spec boots its own app and stays inside its own hospitals.
 */
export async function bootBillingKit(prefix: string) {
  prepareTestEnv();
  process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';
  const owner = createOwnerPrisma();
  const clock = new FakeClock(BILLING_NOW);
  const booted = await bootApp(clock);
  const app: INestApplication = booted.app;
  app.get(AuthRedisService).setKeyPrefix(`${prefix}-${Date.now()}:`);
  const kit = createKit(owner, booted.tokens);
  const A: KitHospital = await kit.hospital(`${prefix}A`);
  const B: KitHospital = await kit.hospital(`${prefix}B`);
  const pharmacy = await owner.module.findUniqueOrThrow({ where: { code: PHARMACY_MODULE_CODE } });
  for (const h of [A, B]) {
    await owner.hospitalModuleSubscription.create({
      data: { tenantId: h.tenant, moduleId: pharmacy.id },
    });
    await owner.branchModule.create({
      data: { tenantId: h.tenant, branchId: h.main, moduleId: pharmacy.id, enabledByIndigo: true },
    });
  }
  await owner.branchModule.create({
    data: { tenantId: A.tenant, branchId: A.east, moduleId: pharmacy.id, enabledByIndigo: true },
  });
  const role = (permissions: readonly string[]) => ({ permissions, scope: 'BRANCH' as const });
  const admin = await kit.person(A, 'pa', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
  const pharmacist = await kit.person(A, 'ph', [A.main], role(PHARMACIST_PERMISSIONS));
  const receptionist = await kit.person(A, 'rc', [A.main], role(['opd.patients.read']));
  const adminEast = await kit.person(A, 'pae', [A.east], role(PHARMACY_ADMIN_PERMISSIONS));
  const adminB = await kit.person(B, 'pab', [B.main], role(PHARMACY_ADMIN_PERMISSIONS));
  const castA = await kit.cast(A);
  const t = {
    admin: admin.token(A.main),
    pharmacist: pharmacist.token(A.main),
    receptionist: receptionist.token(A.main),
    adminEast: adminEast.token(A.east),
    adminB: adminB.token(B.main),
    nobody: castA.nobody,
  };
  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  let seq = 0;
  const stamp = Date.now().toString(36).toUpperCase();
  const tag = () => `${stamp}${(seq += 1)}`;
  return {
    owner,
    clock,
    app,
    A,
    B,
    t,
    http,
    as,
    tag,
    stamp,
    close: async () => {
      await app.close();
      await owner.$disconnect();
    },
    /** A medicine in hospital A (packs of 10 by default, GST set so it can be sold). */
    async medicine(over: Record<string, unknown> = {}, token = t.admin) {
      const res = await http()
        .post('/pharmacy/medicines')
        .set(as(token))
        .send({
          code: `BM${tag()}`,
          name: `Medicine ${tag()}`,
          unitsPerPack: 10,
          gstRateBp: 1200,
          ...over,
        });
      return res.body as { id: string; code: string; name: string };
    },
    async supplier(token = t.admin) {
      const res = await http()
        .post('/pharmacy/suppliers')
        .set(as(token))
        .send({ code: `S${tag()}`, name: `Supplier ${tag()}` });
      return res.body.id as string;
    },
    /** Receive packs of one medicine as a new batch; returns the response. */
    async receive(
      medicineId: string,
      supplierId: string,
      over: Record<string, unknown> = {},
      token = t.admin,
    ) {
      return http()
        .post('/pharmacy/stock/receipts')
        .set(as(token))
        .set('Idempotency-Key', `rcv-${tag()}-key`)
        .send({
          supplierId,
          supplierInvoiceNo: `INV-${tag()}`,
          receivedDate: BILLING_TODAY,
          lines: [
            {
              medicineId,
              batchNumber: `LOT${tag()}`,
              expiry: '12/2031',
              enteredUnit: 'PACK',
              enteredQuantity: 10,
              freeQuantity: 0,
              enteredPricePaise: 5_000,
              mrpPerPackPaise: 10_000,
              ...over,
            },
          ],
        });
    },
    /** A business profile for hospital A (the default) so a sale can be numbered. */
    async profile(token = t.admin, over: Record<string, unknown> = {}) {
      return http()
        .put('/pharmacy/profile')
        .set(as(token))
        .send({
          legalName: 'Shree Medicals',
          addressLine1: '12 Market Road',
          gstin: '29ABCDE1234F1Z5',
          ...over,
        });
    },
  };
}
