import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  IP_NUMBER_FORMAT,
  IP_RESET_DEFAULT,
  ipResetToStored,
} from '../modules/numbering/ip-number';
import type { createKit, KitHospital, OwnerPrisma } from './hospital-test-kit';

/**
 * Shared set-up of the IPD money specs (deposits, refunds, tally, alert): a hospital with IPD on, rooms with
 * dated rates, daily fees, number series, payment modes and the people who act. hospigo_test only.
 */

export const RATES = { general: 100_000, deluxe: 200_000, nursing: 50_000, duty: 30_000 } as const;
export const PER_DAY = RATES.general + RATES.nursing + RATES.duty;

const FY_FORMAT = [
  { type: 'FINANCIAL_YEAR', style: 'SHORT' },
  { type: 'SEPARATOR', text: '/' },
  { type: 'RUNNING', width: 5 },
];

export type IpdCast = {
  h: KitHospital;
  /** Super Admin of the main branch: may do everything, also report and approve. */
  admin: string;
  adminId: string;
  /** Takes deposits, asks for refunds, adds charges. */
  reception: string;
  receptionId: string;
  receptionEast: string;
  /** Approves refunds (and may ask for them, to test that the asker cannot decide). */
  approver: string;
  approverId: string;
  /** Sees the money, changes nothing. */
  reader: string;
  nurse: string;
  nurseId: string;
  nobody: string;
  doctor: string;
  doctorUserId: string;
  doctorId: string;
  doctor2: string;
  doctor2Id: string;
  general: string;
  deluxe: string;
  beds: string[];
  cash: string;
  upi: string;
};

export function ipdKit(
  app: () => INestApplication,
  owner: OwnerPrisma,
  kit: () => ReturnType<typeof createKit>,
  now: () => Date,
) {
  let seq = 0;
  const http = () => request(app().getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const get = (path: string, token: string) => http().get(`/ipd/${path}`).set(auth(token));
  const post = (path: string, token: string, body: object = {}) =>
    http().post(`/ipd/${path}`).set(auth(token)).send(body);
  const put = (path: string, token: string, body: object = {}) =>
    http().put(`/ipd/${path}`).set(auth(token)).send(body);
  const other = (path: string, token: string) => http().get(path).set(auth(token));
  const otherPost = (path: string, token: string, body: object = {}) =>
    http().post(path).set(auth(token)).send(body);
  const key = () => `money-${(seq += 1)}-${Date.now()}`;

  async function hospital(label: string): Promise<IpdCast> {
    const h = await kit().hospital(label);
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
    for (const series of ['BILL', 'RECEIPT', 'REFUND'] as const) {
      await owner.numberSeriesSettings.create({
        data: {
          tenantId: h.tenant,
          series,
          format: FY_FORMAT,
          resetRule: 'FINANCIAL_YEAR',
          fyStartMonth: 4,
        },
      });
    }
    const mode = async (code: string, name: string, requiresReference: boolean) =>
      (
        await owner.paymentMode.create({
          data: { tenantId: h.tenant, code, name, requiresReference },
        })
      ).id;
    const cash = await mode('CASH', 'Cash', false);
    const upi = await mode('UPI', 'UPI', true);

    const cast = await kit().cast(h);
    const person = (name: string, branch: string, permissions: string[]) =>
      kit().person(h, name, [branch], { permissions, scope: 'BRANCH' });
    const desk = [
      'ipd.board.read',
      'ipd.admissions.read',
      'ipd.admissions.create',
      'ipd.beds.allot',
      'ipd.charges.read',
      'ipd.charges.write',
      'ipd.deposits.collect',
      'ipd.refunds.request',
    ];
    const reception = await person('recv', h.main, desk);
    const receptionEast = await person('recve', h.east, desk);
    const approver = await person('appr', h.main, [
      'ipd.charges.read',
      'ipd.refunds.request',
      'ipd.refunds.approve',
    ]);
    const reader = await person('read', h.main, ['ipd.charges.read']);
    const nurse = await person('nurse', h.main, [
      'ipd.board.read',
      'ipd.admissions.read',
      'ipd.tally.write',
    ]);
    const doctor = async (name: string, code: string, printedName: string) => {
      const user = await person(name, h.main, ['ipd.admissions.read', 'ipd.tally.sign']);
      const profile = await owner.doctorProfile.create({
        data: { tenantId: h.tenant, userId: user.id, code, printedName },
      });
      return { token: user.token(h.main), userId: user.id, profileId: profile.id };
    };
    const first = await doctor('doc', 'DR001', 'Dr. Prakash Rao');
    const second = await doctor('doc2', 'DR002', 'Dr. Meena Iyer');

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
    const general = await category('General', RATES.general);
    const deluxe = await category('Deluxe', RATES.deluxe);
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
        nursingPaise: RATES.nursing,
        dutyDoctorPaise: RATES.duty,
        effectiveFrom: new Date('2026-01-01'),
      },
    });
    return {
      h,
      admin: cast.admin,
      adminId: cast.adminId,
      reception: reception.token(h.main),
      receptionId: reception.id,
      receptionEast: receptionEast.token(h.east),
      approver: approver.token(h.main),
      approverId: approver.id,
      reader: reader.token(h.main),
      nurse: nurse.token(h.main),
      nurseId: nurse.id,
      nobody: cast.nobody,
      doctor: first.token,
      doctorUserId: first.userId,
      doctorId: first.profileId,
      doctor2: second.token,
      doctor2Id: second.profileId,
      general,
      deluxe,
      beds,
      cash,
      upi,
    };
  }

  /** An admission dated `days` days ago, in bed `bed` or waiting. */
  async function admit(c: IpdCast, days = 0, bed: number | null = 0) {
    seq += 1;
    const patient = await owner.patient.create({
      data: {
        tenantId: c.h.tenant,
        uhid: `UH${seq}-${c.h.code}`.slice(0, 40),
        registeredBranchId: c.h.main,
        name: `Ramesh Kumar ${seq}`,
        gender: 'M',
        createdBy: c.receptionId,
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
      admittedAt: new Date(now().getTime() - days * 86_400_000).toISOString(),
      ...(bed === null ? {} : { bedId: c.beds[bed] }),
    }).expect(201);
    return { ...(res.body as { id: string; ipNumber: string }), patientId: patient.id };
  }

  const account = async (c: IpdCast, id: string) =>
    (await get(`admissions/${id}/account`, c.reception).expect(200)).body;
  const deposit = (amountPaise: number, extra: object = {}) => ({
    amountPaise,
    paymentModeCode: 'CASH',
    idempotencyKey: key(),
    ...extra,
  });

  /**
   * An OPD consultation bill paid in cash for a patient, through the real reception route, with the person who
   * made it (may collect, read bills and ask for OPD refunds; may also see IPD charges). Once per hospital.
   */
  async function opdBill(c: IpdCast, patientId: string) {
    for (const visitType of ['NEW', 'FOLLOW_UP'] as const) {
      await owner.doctorFee.create({
        data: {
          tenantId: c.h.tenant,
          doctorProfileId: c.doctorId,
          visitType,
          amountPaise: 50_000,
          effectiveFrom: new Date('2020-01-01'),
          createdBy: c.receptionId,
        },
      });
    }
    const desk = await kit().person(c.h, 'opdesk', [c.h.main], {
      scope: 'BRANCH',
      permissions: [
        'opd.visits.create',
        'opd.visits.read',
        'opd.billing.collect',
        'opd.billing.read',
        'opd.refunds.request',
        'patients.registry.read',
        'ipd.charges.read',
      ],
    });
    const res = await otherPost('/opd/visits', desk.token(c.h.main), {
      patientId,
      doctorProfileId: c.doctorId,
      visitType: 'NEW',
      idempotencyKey: key(),
    }).expect(201);
    return {
      desk: desk.token(c.h.main),
      billId: res.body.bill.id as string,
      visitId: res.body.id as string,
      totalPaise: res.body.bill.totalPaise as number,
    };
  }

  return { get, post, put, other, otherPost, key, hospital, admit, account, deposit, opdBill };
}
