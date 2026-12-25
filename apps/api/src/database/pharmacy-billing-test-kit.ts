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
  const settler = await kit.person(A, 'cs', [A.main], role(['pharmacy.credit.settle']));
  const returner = await kit.person(A, 'rt', [A.main], role(['pharmacy.returns.create']));
  const adminEast = await kit.person(A, 'pae', [A.east], role(PHARMACY_ADMIN_PERMISSIONS));
  const adminB = await kit.person(B, 'pab', [B.main], role(PHARMACY_ADMIN_PERMISSIONS));
  const castA = await kit.cast(A);
  const t = {
    admin: admin.token(A.main),
    settler: settler.token(A.main),
    returner: returner.token(A.main),
    pharmacist: pharmacist.token(A.main),
    receptionist: receptionist.token(A.main),
    adminEast: adminEast.token(A.east),
    adminB: adminB.token(B.main),
    nobody: castA.nobody,
  };
  // payment modes: cash, and UPI which needs a reference number
  const mkMode = (tenantId: string, code: string, name: string, requiresReference: boolean) =>
    owner.paymentMode.create({ data: { tenantId, code, name, requiresReference } });
  const cash = await mkMode(A.tenant, 'CASH', 'Cash', false);
  const upi = await mkMode(A.tenant, 'UPI', 'UPI', true);
  const cashB = await mkMode(B.tenant, 'CASH', 'Cash', false);
  const modes = { cash: cash.id, upi: upi.id, cashB: cashB.id };
  await owner.opdSettings.upsert({
    where: { tenantId: A.tenant },
    create: { tenantId: A.tenant, tokenPrefix: 'T', timezone: 'Asia/Kolkata' },
    update: { tokenPrefix: 'T', timezone: 'Asia/Kolkata' },
  });
  const adminUser = await owner.user.findFirstOrThrow({
    where: { tenantId: A.tenant, id: admin.id },
  });
  const docUser = await kit.person(A, 'dr', [A.main]);
  const doctor = await owner.doctorProfile.create({
    data: {
      tenantId: A.tenant,
      userId: docUser.id,
      code: `D${Date.now().toString(36).toUpperCase()}`,
      printedName: 'Dr. A. Rao',
      registrationNo: 'KMC-12345',
    },
  });
  let rxSeq = 0;
  let feeId: string | undefined;
  let tokenNo = 100;
  /** A completed OPD prescription of hospital A, written into the OPD tables (as the doctor's screen leaves it). */
  const rx = async (o: { lines?: number; branch?: string } = {}) => {
    const branch = o.branch ?? A.main;
    rxSeq += 1;
    const name = `Rx Patient ${stamp}${rxSeq}`;
    const patient = await owner.patient.create({
      data: {
        tenantId: A.tenant,
        uhid: `UH${stamp}${rxSeq}`,
        registeredBranchId: branch,
        name,
        phone: `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`,
        createdBy: adminUser.id,
      },
    });
    const visit = await owner.opdVisit.create({
      data: {
        tenantId: A.tenant,
        branchId: branch,
        patientId: patient.id,
        doctorProfileId: doctor.id,
        visitType: 'NEW',
        visitDate: new Date('2026-12-05T00:00:00.000Z'),
        createdBy: adminUser.id,
      },
    });
    feeId ??= (
      await owner.doctorFee.create({
        data: {
          tenantId: A.tenant,
          doctorProfileId: doctor.id,
          visitType: 'NEW',
          amountPaise: 500,
          effectiveFrom: new Date('2020-01-01T00:00:00.000Z'),
          createdBy: adminUser.id,
        },
      })
    ).id;
    const fee = { id: feeId };
    await owner.$transaction(async (tx) => {
      const bill = await tx.bill.create({
        data: {
          tenantId: A.tenant,
          branchId: branch,
          visitId: visit.id,
          billType: 'CONSULTATION',
          billNumber: `BILL${stamp}${rxSeq}`,
          subtotalPaise: 500,
          totalPaise: 500,
          idempotencyKey: `billkey${stamp}${rxSeq}`,
          createdBy: adminUser.id,
        },
      });
      await tx.billLine.create({
        data: {
          tenantId: A.tenant,
          billId: bill.id,
          lineNo: 1,
          kind: 'CONSULTATION',
          doctorFeeId: fee.id,
          codeSnapshot: 'CONS',
          descriptionSnapshot: 'Consultation',
          unitPricePaise: 500,
          lineTotalPaise: 500,
        },
      });
      const receipt = await tx.receipt.create({
        data: {
          tenantId: A.tenant,
          billId: bill.id,
          branchId: branch,
          receiptNumber: `RCPT${stamp}${rxSeq}`,
          totalPaise: 500,
          issuedBy: adminUser.id,
          idempotencyKey: `rcptkey${stamp}${rxSeq}`,
        },
      });
      await tx.payment.create({
        data: {
          tenantId: A.tenant,
          billId: bill.id,
          branchId: branch,
          receiptId: receipt.id,
          paymentModeId: cash.id,
          amountPaise: 500,
          receivedBy: adminUser.id,
          idempotencyKey: `paykey${stamp}${rxSeq}`,
        },
      });
    });
    await owner.opdVisit.update({
      where: { id: visit.id },
      data: {
        status: 'WAITING',
        tokenDate: new Date('2026-12-05T00:00:00.000Z'),
        tokenNo: (tokenNo += 1),
        queuedAt: new Date(),
      },
    });
    await owner.opdVisit.update({
      where: { id: visit.id },
      data: { status: 'IN_CONSULTATION', consultationStartedAt: new Date() },
    });
    const note = await owner.consultation.create({
      data: { tenantId: A.tenant, branchId: branch, visitId: visit.id, doctorProfileId: doctor.id },
    });
    const itemIds: string[] = [];
    for (let i = 1; i <= (o.lines ?? 2); i += 1) {
      const item = await owner.prescriptionItem.create({
        data: {
          tenantId: A.tenant,
          branchId: branch,
          visitId: visit.id,
          consultationId: note.id,
          lineNo: i,
          medicineName: `Medicine ${i}`,
          isUnlisted: true,
          dose: '1 tablet',
          frequency: '3 times a day',
          duration: '5 days',
        },
      });
      itemIds.push(item.id);
    }
    await owner.consultation.update({
      where: { id: note.id },
      data: {
        status: 'COMPLETED',
        complaints: 'Fever',
        diagnosis: 'Viral fever',
        completedAt: new Date('2026-12-05T06:30:00Z'),
      },
    });
    await owner.opdVisit.update({
      where: { id: visit.id },
      data: { status: 'COMPLETED', completedAt: new Date('2026-12-05T06:30:00Z') },
    });
    return { consultationId: note.id, patientId: patient.id, itemIds, name };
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
    kit,
    modes,
    rx,
    /** a person who may sell but holds no price-change, credit, discount or department right */
    async limitedSeller() {
      const person = await kit.person(
        A,
        `ls${tag()}`,
        [A.main],
        role(['pharmacy.sales.write', 'pharmacy.dispense.write', 'pharmacy.stock.read']),
      );
      return person.token(A.main);
    },
    /** a new staff member of hospital A (a user with no role) to link a STAFF customer to */
    async newStaff() {
      return kit.person(A, `st${tag()}`, [A.main]);
    },
    /** a staff member (a user of hospital A) to link a STAFF customer to */
    staffUserId: receptionist.id,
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
