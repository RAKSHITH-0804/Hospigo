import { randomBytes } from 'node:crypto';
import 'reflect-metadata';
import 'dotenv/config';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { SECRET_KEY_ENV, SecretBox } from '../../common/secret-box';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, prepareTestEnv } from '../../database/hospital-test-kit';
import { AuthRedisService } from '../auth/auth-redis.service';
import { ROLE_TEMPLATES } from '../staff/staff.config';
import {
  RADIOLOGIST_PERMISSIONS,
  RADIOLOGY_ADMIN_PERMISSIONS,
  RADIOLOGY_COUNTER_PERMISSIONS,
  TECHNICIAN_PERMISSIONS,
} from './radiology-roles';
import { RADIOLOGY_MODULE_CODE, RADIOLOGY_PERMISSION } from './radiology.config';

/** JSON bodies of the HTTP responses are checked field by field in these tests. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Loose = any;

export const FY_FORMAT = [
  { type: 'FINANCIAL_YEAR', style: 'SHORT' },
  { type: 'SEPARATOR', text: '/' },
  { type: 'RUNNING', width: 5 },
];

const DOCTOR_PERMS = [
  'opd.masters.read',
  'opd.visits.read',
  'opd.queue.read',
  'opd.vitals.read',
  'opd.vitals.write',
  'opd.notes.read',
  'opd.notes.write',
  'opd.investigations.order',
  'patients.registry.read',
] as const;
/** What the real Receptionist starting set carries (OPD and the Radiology reading codes), taken from the template itself. */
const REAL_RECEPTIONIST_PERMS: readonly string[] =
  ROLE_TEMPLATES.find((t) => t.key === 'RECEPTIONIST')?.permissions ?? [];
/** What the real Nurse starting set carries (it holds no Radiology code), taken from the template itself. */
const REAL_NURSE_PERMS: readonly string[] =
  ROLE_TEMPLATES.find((t) => t.key === 'NURSE')?.permissions ?? [];
const RECEPTION_PERMS = [
  'opd.visits.create',
  'opd.visits.read',
  'opd.billing.collect',
  'opd.billing.read',
  'opd.queue.read',
  'patients.registry.read',
  'patients.registry.write',
  'opd.investigations.bill',
  'opd.refunds.request',
] as const;

export type KitHospital = {
  tenant: string;
  main: string;
  east: string;
  staff: string;
  doctorProfile: string;
  items: Record<string, string>;
  tokens: Record<string, string>;
  users: Record<string, string>;
};

export type RadiologyKit = Awaited<ReturnType<typeof bootRadiologyKit>>;

/**
 * Test kit of the Radiology specs (hospigo_test). Three hospitals:
 *   A: OPD + Radiology on in the MAIN branch only (EAST has OPD but no Radiology), with lab tests and scans;
 *   B: OPD + Radiology on, with its own scans (to prove the hospitals never see each other);
 *   C: OPD only, with a lab test and a scan-category item (Radiology never switched on).
 * People of A (token branch MAIN unless named): recv (reception + counter), reception (the real Receptionist set), doc (doctor), admin (Radiology Admin),
 * tech, radiologist, nobody, adminEast (Radiology Admin in EAST, where the module is off).
 */
export async function bootRadiologyKit(prefix: string) {
  prepareTestEnv();
  // a key for the sealed sender credentials, made for this test process only (never read from or written to a file)
  process.env[SECRET_KEY_ENV] = process.env[SECRET_KEY_ENV] || randomBytes(32).toString('hex');
  process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';
  // the specs upload, share and export far more often than a person would: the per-person limits are raised here and
  // tested on their own (the delivery spec lowers one of them for a moment)
  process.env.RADIOLOGY_RATE_LIMIT_UPLOAD_PER_MIN = '1000';
  process.env.RADIOLOGY_RATE_LIMIT_SHARE_PER_MIN = '1000';
  process.env.RADIOLOGY_RATE_LIMIT_EXPORT_PER_MIN = '1000';
  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  const booted = await bootApp(clock);
  const app: INestApplication = booted.app;
  app.get(AuthRedisService).setKeyPrefix(`${prefix}-${Date.now()}:`);
  const tokenService = booted.tokens;
  const stamp = Date.now();
  let seq = 0;
  const uniq = (p: string) => `${p}-${stamp}-${(seq += 1)}`;

  const opd = await owner.module.upsert({
    where: { code: 'OPD' },
    create: { code: 'OPD', name: 'Outpatient' },
    update: { isActive: true },
  });
  const billing = await owner.module.upsert({
    where: { code: 'BILLING' },
    create: { code: 'BILLING', name: 'Billing' },
    update: { isActive: true },
  });
  const radiologyModule = await owner.module.findUniqueOrThrow({
    where: { code: RADIOLOGY_MODULE_CODE },
  });
  const allCodes = [
    ...new Set([
      ...DOCTOR_PERMS,
      ...RECEPTION_PERMS,
      ...REAL_RECEPTIONIST_PERMS,
      ...RADIOLOGY_ADMIN_PERMISSIONS,
      ...RADIOLOGY_COUNTER_PERMISSIONS,
      ...TECHNICIAN_PERMISSIONS,
      ...RADIOLOGIST_PERMISSIONS,
      'opd.refunds.approve',
      'opd.prints.clinical',
      'patients.history.view_all',
      ...REAL_NURSE_PERMS,
      // codes the review spec gives to people it adds later
      'opd.reports.read',
      'pharmacy.inbox.read',
      'pharmacy.prescriptions.print',
      'pharmacy.dispense.write',
      ...Object.values(RADIOLOGY_PERMISSION),
    ]),
  ];
  const perms = await owner.permission.findMany({ where: { code: { in: allCodes } } });
  if (perms.length !== allCodes.length) {
    throw new Error('permissions missing from the test catalog (re-run the reference seed)');
  }
  const permId = Object.fromEntries(perms.map((p) => [p.code, p.id]));

  async function hospital(
    label: string,
    o: { radiology: boolean; radiologyEast?: boolean },
  ): Promise<KitHospital> {
    const hospitalRow = await owner.hospital.create({
      data: {
        code: `RD_${prefix}_${label}_${stamp}`,
        name: `Radiology kit ${label}`,
        isTest: true,
        branches: {
          create: [
            { code: 'MAIN', name: 'Main', isMain: true, accessCode: `rd-${label}-m-${stamp}` },
            { code: 'EAST', name: 'East', isMain: false, accessCode: `rd-${label}-e-${stamp}` },
          ],
        },
      },
      include: { branches: true },
    });
    if (o.radiology) {
      // every Radiology hospital of the kit has its own WhatsApp sender, so a send works unless a spec switches it off
      await owner.hospitalMessageSender.create({
        data: {
          tenantId: hospitalRow.id,
          channel: 'WHATSAPP',
          senderNumber: '+918041234567',
          credentialsSealed: SecretBox.fromEnv()!.seal('kit-sender-credentials'),
          enabled: true,
          changedBy: 'kit',
        },
      });
    }
    const tenant = hospitalRow.id;
    const main = hospitalRow.branches.find((b) => b.code === 'MAIN')!.id;
    const east = hospitalRow.branches.find((b) => b.code === 'EAST')!.id;
    const modules = [
      { id: opd.id, branches: [main, east] },
      { id: billing.id, branches: [main, east] },
    ];
    if (o.radiology) {
      modules.push({
        id: radiologyModule.id,
        branches: o.radiologyEast ? [main, east] : [main],
      });
    }
    for (const m of modules) {
      await owner.hospitalModuleSubscription.create({ data: { tenantId: tenant, moduleId: m.id } });
      for (const branchId of m.branches) {
        await owner.branchModule.create({
          data: { tenantId: tenant, branchId, moduleId: m.id, enabledByIndigo: true },
        });
      }
    }
    await owner.opdSettings.create({
      data: { tenantId: tenant, followUpFreeDays: 7, tokenPrefix: 'T', timezone: 'Asia/Kolkata' },
    });
    for (const series of ['BILL', 'RECEIPT', 'REFUND'] as const) {
      await owner.numberSeriesSettings.create({
        data: {
          tenantId: tenant,
          series,
          format: FY_FORMAT,
          resetRule: 'FINANCIAL_YEAR',
          fyStartMonth: 4,
        },
      });
    }
    await owner.paymentMode.create({
      data: { tenantId: tenant, code: 'CASH', name: 'CASH', requiresReference: false },
    });
    await owner.paymentMode.create({
      data: { tenantId: tenant, code: 'UPI', name: 'UPI', requiresReference: true },
    });
    const staff = await owner.user.create({
      data: {
        tenantId: tenant,
        code: `S${label}${stamp}`,
        email: `rd_s_${label}_${stamp}@example.test`,
        displayName: 'Setup',
        passwordHash: 'x',
      },
    });
    const item = async (
      code: string,
      name: string,
      price: number | null,
      scan?: { modality: string },
    ) => {
      const row = await owner.chargeItem.create({
        data: {
          tenantId: tenant,
          code,
          name,
          kind: code === 'REG' ? 'REGISTRATION' : 'INVESTIGATION',
          ...(scan ? { category: 'RADIOLOGY' as const, modality: scan.modality } : {}),
        },
      });
      if (price !== null) {
        await owner.chargeItemPrice.create({
          data: {
            tenantId: tenant,
            chargeItemId: row.id,
            amountPaise: price,
            effectiveFrom: new Date('2020-01-01'),
            createdBy: staff.id,
          },
        });
      }
      return row.id;
    };
    const items: Record<string, string> = {
      reg: await item('REG', 'Registration', 10_000),
      labA: await item('INVA', 'Blood sugar fasting', 30_000),
      labB: await item('INVB', 'Lipid profile', 60_000),
      xray: await item('XR-CHEST', 'X-ray chest PA view', 40_000, { modality: 'XRAY' }),
      usg: await item('USG-ABD', 'Ultrasound abdomen', 90_000, { modality: 'USG' }),
    };
    if (o.radiology) {
      for (const modality of ['XRAY', 'USG', 'CT']) {
        await owner.radiologyHospitalModality.create({
          data: { tenantId: tenant, modality, changedBy: 'kit' },
        });
      }
    }

    const users: Record<string, string> = {};
    const tokens: Record<string, string> = {};
    async function makeUser(key: string, codes: readonly string[], branches: string[]) {
      const u = await owner.user.create({
        data: {
          tenantId: tenant,
          code: `${key}${label}${stamp}`.slice(0, 40),
          email: `rd_${key}_${label}_${stamp}@example.test`,
          displayName: `Person ${key} ${label}`,
          passwordHash: 'x',
        },
      });
      for (const branchId of branches) {
        await owner.userBranch.create({ data: { tenantId: tenant, userId: u.id, branchId } });
      }
      if (codes.length > 0) {
        const role = await owner.role.create({
          data: { tenantId: tenant, code: `R_${key}_${stamp}`, name: key },
        });
        for (const code of codes) {
          await owner.rolePermission.create({
            data: { tenantId: tenant, roleId: role.id, permissionId: permId[code]! },
          });
        }
        const assignment = await owner.roleAssignment.create({
          data: { tenantId: tenant, userId: u.id, roleId: role.id, scopeType: 'BRANCH' },
        });
        for (const branchId of branches) {
          await owner.roleAssignmentBranch.create({
            data: { tenantId: tenant, assignmentId: assignment.id, branchId },
          });
        }
      }
      users[key] = u.id;
      tokens[key] = tokenService.signHospitalAccess({
        tenantId: tenant,
        userId: u.id,
        branchId: branches[0]!,
      });
      return u;
    }
    await makeUser('recv', [...RECEPTION_PERMS, ...RADIOLOGY_COUNTER_PERMISSIONS], [main]);
    await makeUser('recvLab', RECEPTION_PERMS, [main]);
    // a counter that sees the scan orders and collects only the OPD money
    await makeUser('recvSee', [...RECEPTION_PERMS, RADIOLOGY_PERMISSION.ordersRead], [main]);
    // the real Receptionist starting set: no work-list, upload or totals code, so the scope rule is what lets them open a report
    await makeUser('reception', REAL_RECEPTIONIST_PERMS, [main]);
    // the counter of Radiology with NO OPD code at all: bills scans with radiology.bills.collect alone
    await makeUser('radCounter', RADIOLOGY_COUNTER_PERMISSIONS, [main]);
    await makeUser('refunder', ['opd.refunds.approve', 'opd.billing.read'], [main]);
    await makeUser('admin', RADIOLOGY_ADMIN_PERMISSIONS, [main]);
    // what a Super Admin or Admin really holds: every Radiology code except replacing a report
    await makeUser(
      'adminAll',
      Object.values(RADIOLOGY_PERMISSION).filter((c) => c !== RADIOLOGY_PERMISSION.reportReplace),
      [main],
    );
    await makeUser('tech', TECHNICIAN_PERMISSIONS, [main]);
    await makeUser('radiologist', RADIOLOGIST_PERMISSIONS, [main]);
    await makeUser('adminEast', RADIOLOGY_ADMIN_PERMISSIONS, [east]);
    // reads the scan status list and nothing else
    await makeUser('statusViewer', [RADIOLOGY_PERMISSION.statusRead], [main]);
    // may read reports but has no doctor profile and no staff code: sees none (the scope rule)
    await makeUser('readerOnly', [RADIOLOGY_PERMISSION.reportRead], [main]);
    await makeUser('nobody', [], [main]);
    // the real Nurse starting set: vitals, queue, notes, prints and the Report review; no Radiology code at all
    await makeUser('nurse', REAL_NURSE_PERMS, [main]);
    // the doctor may read the reports of their own patients (the code the Doctor starting set carries)
    const doc = await makeUser('doc', [...DOCTOR_PERMS, RADIOLOGY_PERMISSION.reportRead], [main]);
    const profile = await owner.doctorProfile.create({
      data: { tenantId: tenant, userId: doc.id, code: `DOC_${label}_${stamp}` },
    });
    for (const type of ['NEW', 'FOLLOW_UP'] as const) {
      await owner.doctorFee.create({
        data: {
          tenantId: tenant,
          doctorProfileId: profile.id,
          visitType: type,
          amountPaise: 50_000,
          effectiveFrom: new Date('2020-01-01'),
          createdBy: staff.id,
        },
      });
    }
    // a second doctor with a profile of their own: sees nothing of the first doctor's patients
    const doc2 = await makeUser('doc2', [...DOCTOR_PERMS, RADIOLOGY_PERMISSION.reportRead], [main]);
    await owner.doctorProfile.create({
      data: { tenantId: tenant, userId: doc2.id, code: `DOC2_${label}_${stamp}` },
    });
    // a doctor who may open any patient's whole history (the Doctor starting set carries the code): sees every report of a patient
    const docHistory = await makeUser(
      'docHistory',
      [
        ...DOCTOR_PERMS,
        RADIOLOGY_PERMISSION.reportRead,
        'patients.history.view_all',
        'opd.prints.clinical',
      ],
      [main],
    );
    await owner.doctorProfile.create({
      data: { tenantId: tenant, userId: docHistory.id, code: `DOCH_${label}_${stamp}` },
    });
    // what the Nurse may do with clinical data: print only (no history right), in the main branch and in the east branch
    await makeUser('printer', ['opd.prints.clinical', 'patients.registry.read'], [main]);
    await makeUser('printerEast', ['opd.prints.clinical', 'patients.registry.read'], [east]);
    return {
      tenant,
      main,
      east,
      staff: staff.id,
      doctorProfile: profile.id,
      items,
      tokens,
      users,
    };
  }

  const A = await hospital('A', { radiology: true });
  const B = await hospital('B', { radiology: true });
  const C = await hospital('C', { radiology: false });

  /** A person made after the hospitals (for a spec that switches another module on): a role of their own, one branch. */
  async function addUser(
    h: KitHospital,
    key: string,
    codes: readonly string[],
    branchId: string = h.main,
  ): Promise<string> {
    const u = await owner.user.create({
      data: {
        tenantId: h.tenant,
        code: `${key}${stamp}`.slice(0, 40),
        email: `rd_${key}_${stamp}@example.test`,
        displayName: `Person ${key}`,
        passwordHash: 'x',
      },
    });
    await owner.userBranch.create({ data: { tenantId: h.tenant, userId: u.id, branchId } });
    const role = await owner.role.create({
      data: { tenantId: h.tenant, code: `R_${key}_${stamp}`, name: key },
    });
    for (const code of codes) {
      await owner.rolePermission.create({
        data: { tenantId: h.tenant, roleId: role.id, permissionId: permId[code]! },
      });
    }
    const assignment = await owner.roleAssignment.create({
      data: { tenantId: h.tenant, userId: u.id, roleId: role.id, scopeType: 'BRANCH' },
    });
    await owner.roleAssignmentBranch.create({
      data: { tenantId: h.tenant, assignmentId: assignment.id, branchId },
    });
    h.users[key] = u.id;
    h.tokens[key] = tokenService.signHospitalAccess({
      tenantId: h.tenant,
      userId: u.id,
      branchId,
    });
    return u.id;
  }

  const http = () => request(app.getHttpServer());
  const as = (h: KitHospital, who: string) => ({ Authorization: `Bearer ${h.tokens[who]}` });
  const get = (h: KitHospital, who: string, url: string) => http().get(url).set(as(h, who));
  const post = (h: KitHospital, who: string, url: string, body?: object) =>
    http()
      .post(url)
      .set(as(h, who))
      .send(body ?? {});
  const put = (h: KitHospital, who: string, url: string, body: object) =>
    http().put(url).set(as(h, who)).send(body);

  let patientCounter = 0;
  async function newPatient(h: KitHospital): Promise<string> {
    patientCounter += 1;
    const p = await owner.patient.create({
      data: {
        tenantId: h.tenant,
        uhid: `RD${h.tenant.slice(-6)}${stamp}${patientCounter}`,
        registeredBranchId: h.main,
        name: `Patient ${patientCounter}`,
        gender: 'F',
        createdBy: h.staff,
      },
    });
    return p.id;
  }

  /** A visit in consultation, made through the real reception and doctor APIs. */
  async function consulting(h: KitHospital): Promise<{ id: string }> {
    const res = await post(h, 'recv', '/opd/visits', {
      patientId: await newPatient(h),
      doctorProfileId: h.doctorProfile,
      visitType: 'NEW',
      idempotencyKey: uniq('KEY-RD'),
    });
    expect([200, 201]).toContain(res.status);
    const started = await post(h, 'doc', `/opd/visits/${res.body.id}/start`);
    expect(started.status).toBe(200);
    return { id: res.body.id as string };
  }
  const order = (h: KitHospital, id: string, ids: string[]) =>
    put(h, 'doc', `/opd/visits/${id}/investigations`, { chargeItemIds: ids });

  /** The orders of a visit by test code (made through the real OPD route). */
  async function orderIdsOf(h: KitHospital, visitId: string): Promise<Record<string, string>> {
    const res = await get(h, 'recv', `/opd/visits/${visitId}/investigations`);
    expect(res.status).toBe(200);
    return Object.fromEntries(res.body.orders.map((o: Loose) => [o.code, o.id]));
  }

  /**
   * A visit whose scans the doctor ordered and the counter billed and took cash for, through the real routes.
   * Returns the visit, the bill and the work items (studies) of the scans.
   */
  async function paidScans(
    h: KitHospital,
    keys: Array<'xray' | 'usg'> = ['xray'],
  ): Promise<{ visitId: string; billId: string; studyIds: string[]; studies: Loose[] }> {
    const v = await consulting(h);
    expect(
      (
        await order(
          h,
          v.id,
          keys.map((x) => h.items[x]!),
        )
      ).status,
    ).toBe(200);
    const ids = await orderIdsOf(h, v.id);
    const codes = keys.map((x) => (x === 'xray' ? 'XR-CHEST' : 'USG-ABD'));
    const res = await post(h, 'recv', `/radiology/orders/${v.id}/bills`, {
      orderIds: codes.map((c) => ids[c]),
      idempotencyKey: uniq('KEY-RB'),
    });
    expect(res.status).toBe(201);
    return {
      visitId: v.id,
      billId: res.body.bill.id as string,
      studyIds: res.body.scans.map((x: Loose) => x.id as string),
      studies: res.body.scans,
    };
  }

  /** A CT scan (contrast possible) of a hospital, made on first use so the other specs' scan lists stay as they are. */
  const ctCache = new Map<string, string>();
  async function ctScan(h: KitHospital): Promise<string> {
    const known = ctCache.get(h.tenant);
    if (known) {
      return known;
    }
    const item = await owner.chargeItem.create({
      data: {
        tenantId: h.tenant,
        code: 'CT-ABD',
        name: 'CT abdomen with contrast',
        kind: 'INVESTIGATION',
        category: 'RADIOLOGY',
        modality: 'CT',
      },
    });
    await owner.chargeItemPrice.create({
      data: {
        tenantId: h.tenant,
        chargeItemId: item.id,
        amountPaise: 250_000,
        effectiveFrom: new Date('2020-01-01'),
        createdBy: h.staff,
      },
    });
    await owner.radiologyScanProfile.create({
      data: { tenantId: h.tenant, chargeItemId: item.id, contrastPossible: true },
    });
    ctCache.set(h.tenant, item.id);
    return item.id;
  }

  /** A contrast or film item of the MAIN branch with a count. */
  async function newConsumable(
    h: KitHospital,
    o: { kind: 'CONTRAST' | 'FILM'; onHand: number; low?: number },
  ): Promise<string> {
    const row = await owner.radiologyConsumable.create({
      data: {
        tenantId: h.tenant,
        branchId: h.main,
        code: uniq(o.kind === 'CONTRAST' ? 'CON' : 'FIL'),
        name: o.kind === 'CONTRAST' ? 'Iohexol 350 bottle' : 'Dry film 14x17 pack',
        kind: o.kind,
        unit: o.kind === 'CONTRAST' ? 'BOTTLE' : 'PACK',
        onHand: o.onHand,
        lowStockLevel: o.low ?? 0,
      },
    });
    return row.id;
  }

  /** Like paidScans, for any scan items of the hospital (ids from h.items or ctScan). */
  async function paidItems(
    h: KitHospital,
    itemIds: string[],
  ): Promise<{ visitId: string; billId: string; studyIds: string[]; studies: Loose[] }> {
    const v = await consulting(h);
    expect((await order(h, v.id, itemIds)).status).toBe(200);
    const res0 = await get(h, 'recv', `/opd/visits/${v.id}/investigations`);
    const orderIds = res0.body.orders.map((o: Loose) => o.id as string);
    const res = await post(h, 'recv', `/radiology/orders/${v.id}/bills`, {
      orderIds,
      idempotencyKey: uniq('KEY-RB'),
    });
    expect(res.status).toBe(201);
    return {
      visitId: v.id,
      billId: res.body.bill.id as string,
      studyIds: res.body.scans.map((x: Loose) => x.id as string),
      studies: res.body.scans,
    };
  }

  async function close(): Promise<void> {
    await app.close();
    await owner.$disconnect();
  }

  return {
    app,
    clock,
    owner,
    A,
    B,
    C,
    stamp,
    uniq,
    tokenService,
    http,
    as,
    get,
    post,
    put,
    consulting,
    order,
    orderIdsOf,
    paidScans,
    paidItems,
    addUser,
    ctScan,
    newConsumable,
    newPatient,
    close,
  };
}
