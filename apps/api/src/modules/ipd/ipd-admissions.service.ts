import { HttpException, Inject, Injectable } from '@nestjs/common';
import { ageParts } from '../../common/age';
import { CLOCK, type Clock } from '../../common/clock';
import { readHospitalNumber } from '../../database/hospital-number';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import type { IpdAdmission, IpdBedAssignment, Prisma } from '../../generated/prisma';
import { AccessService } from '../access/access.service';
import { ActivityService } from '../activity/activity.service';
import { IP_SERIES } from '../numbering/ip-number';
import { NumberSeriesService } from '../numbering/number-series.service';
import { OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import { localDate, startOfLocalDay } from '../opd-prices/local-date';
import type { IpdActor } from './ipd-actor';
import {
  ADMISSION_LIMITS,
  notBefore,
  parseAdmission,
  parseAllot,
  parseBilling,
  parseCancel,
  parseDetails,
  parseTimeCorrection,
  parseTransfer,
  withinBackDays,
  withinCorrectionDays,
  type AdmissionDetails,
} from './ipd-admission.rules';
import { takeBed } from './ipd-beds';
import { addDays } from './ipd-day-count';
import {
  DOCTOR_NAMES,
  doctorKey,
  doctorNameOf,
  findDoctor,
  staffName,
  visitingName,
  visitingSigners,
} from './ipd-doctors';
import type { OutsideDoctor } from './ipd-visiting.rules';
import { assertCancellable } from './ipd-account.service';
import { orderFigures, pendingOrderWhere } from './ipd-order-counts';
import { BED_INCLUDE, bedView } from './ipd-bed-view';
import { alertedAdmissions } from './ipd-alert';
import { assertDiscountsStillCovered, heldByAdmission, totalsOf } from './ipd-money.shared';
import { signableOf } from './ipd-tally-state';
import {
  asDate,
  bringUpToDate,
  chargesOf,
  liveCharges,
  reverseDailyCharges,
} from './ipd-bring-up-to-date';
import {
  conflict,
  invalid,
  IpdErrorCode,
  ipdError,
  isUniqueViolation,
  notFound,
} from './ipd-errors';
import { IpdWaitingService } from './ipd-waiting.service';
import { BACKDATE_DAYS, IPD_AUDIT, IPD_MODULE, IPD_PERMISSIONS } from './ipd.config';
import { returnableDeposits } from '../opd-reports/daily-collection.service';
import { OVER_STATUSES } from './ipd-occupancy';

const active = () => ({ notIn: [...OVER_STATUSES] });

const OVER: readonly string[] = OVER_STATUSES;

type Branch = { tenantId: string; branchId: string };

/** Deposits taken, deposits given back and discounts given since the hospital's midnight. */
async function moneyToday(tx: TenantTx, branch: Branch, since: Date) {
  const admissionId = { not: null };
  const [taken, returned, discounts] = await Promise.all([
    tx.payment.aggregate({
      where: { ...branch, admissionId, paidAt: { gte: since } },
      _sum: { amountPaise: true },
    }),
    tx.refund.aggregate({
      where: { ...branch, admissionId, refundedAt: { gte: since } },
      _sum: { amountPaise: true },
    }),
    tx.ipdDiscount.findMany({ where: { ...branch, createdAt: { gte: since } } }),
  ]);
  // a discount taken back the same day was not given
  const reversed = new Set(discounts.map((d) => d.reversesId));
  return {
    depositsPaise: taken._sum.amountPaise ?? 0,
    refundsPaise: returned._sum.amountPaise ?? 0,
    discountsPaise: discounts
      .filter((d) => d.entryType === 'DISCOUNT' && !reversed.has(d.id))
      .reduce((total, d) => total + d.amountPaise, 0),
  };
}

/**
 * Days of a patient and doctor with something waiting for a signature: those a doctor can sign (only his own
 * when `doctorId` is given), and apart from them those of outside doctors who cannot sign here.
 */
async function tallyDaysToSign(tx: TenantTx, actor: IpdActor, branch: Branch, doctorId?: string) {
  const days = await tx.ipdTallyEntry.groupBy({
    by: ['admissionId', 'doctorProfileId', 'visitingDoctorId', 'tallyDate'],
    where: {
      ...branch,
      signatures: { none: {} },
      admission: { status: active() },
      OR: [
        { reversesId: null, reversal: { is: null } },
        { reverses: { is: { signatures: { some: {} } } } },
      ],
    },
  });
  const signers = await visitingSigners(tx, actor, [
    ...new Set(days.flatMap((d) => d.visitingDoctorId ?? [])),
  ]);
  const stuck = days.filter((d) => d.visitingDoctorId && !signers.has(d.visitingDoctorId)).length;
  const toSign = doctorId
    ? days.filter((d) => d.doctorProfileId === doctorId).length
    : days.length - stuck;
  return { tallyDaysToSign: toSign, ...(stuck > 0 ? { tallyDaysNoSigner: stuck } : {}) };
}

/** When the patient was admitted: the correction, else what was recorded. */
const admittedTime = (a: { admittedAt: Date; correctedAdmittedAt: Date | null }) =>
  a.correctedAdmittedAt ?? a.admittedAt;

/** The stored column of a detail, under the name the history and the screens use. */
const DETAIL_NAMES: Record<Exclude<keyof AdmissionDetails, 'outsideDoctor'>, string> = {
  source: 'source',
  consultantId: 'consultant',
  reason: 'reason',
  referredBy: 'referredBy',
  isMlc: 'mlc',
  isInsured: 'insured',
  insurerName: 'insurerName',
  policyNumber: 'policyNumber',
  attenderName: 'attenderName',
  attenderRelation: 'attenderRelation',
  attenderPhone: 'attenderPhone',
  attenderAddress: 'attenderAddress',
};

type Change = { field: string; old: string | boolean | null; new: string | boolean | null };

export type AdmissionFilter = {
  status: 'in' | 'discharged' | 'all';
  consultantId: string | null;
  categoryId: string | null;
  /** Null: insured and self-pay. */
  insured: boolean | null;
  q: string;
  page: number;
};

/** The open bed of an admission, with what a screen needs to name it. */
const PEOPLE = {
  patient: true,
  consultant: DOCTOR_NAMES.doctor,
  visitingConsultant: DOCTOR_NAMES.visitingDoctor,
} satisfies Prisma.IpdAdmissionInclude;

type PeopleRow = Prisma.IpdAdmissionGetPayload<{ include: typeof PEOPLE }>;

const consultantName = (a: Pick<PeopleRow, 'consultant' | 'visitingConsultant'>) =>
  doctorNameOf({ doctor: a.consultant, visitingDoctor: a.visitingConsultant });

/** The one id of an admission's consultant, staff or outside. */
const consultantKey = (a: { consultantId: string | null; visitingConsultantId: string | null }) =>
  doctorKey({ doctorProfileId: a.consultantId, visitingDoctorId: a.visitingConsultantId });

const columnsOf = (d: { doctorProfileId: string | null; visitingDoctorId: string | null }) => ({
  consultantId: d.doctorProfileId,
  visitingConsultantId: d.visitingDoctorId,
});

/** A bed is found by its ward or room name, or as the lists name it ("Male general, bed 3"). */
function bedSearch(q: string): Prisma.IpdBedWhereInput[] {
  const named = (name: string): Prisma.IpdBedWhereInput => ({
    ward: { name: { contains: name, mode: 'insensitive' } },
  });
  const numbered = /^(.*?)[\s,]*(?:\bbed)?\s+(\d{1,3})$/i.exec(q) ?? /^()bed\s*(\d{1,3})$/i.exec(q);
  return numbered
    ? [named(q), { ...named(numbered[1]!.trim()), bedNo: Number(numbered[2]) }]
    : [named(q)];
}

/** Admissions of the active branch: admit, give a bed, move, correct, cancel and read. No money and no discharge yet. */
@Injectable()
export class IpdAdmissionsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly numbering: NumberSeriesService,
    private readonly activity: ActivityService,
    private readonly waitingService: IpdWaitingService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async zone(tx: TenantTx, tenantId: string): Promise<string> {
    const opd = await tx.opdSettings.findUnique({ where: { tenantId } });
    return opd?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone;
  }

  /** One line on the admission, with its IP number; also for a cancel request about it. */
  async audit(
    tx: TenantTx,
    actor: IpdActor,
    action: string,
    admission: { id: string; ipNumber: string },
    metadata: Prisma.InputJsonObject = {},
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action,
        entityType: 'ipd_admission',
        entityId: admission.id,
        entityLabel: admission.ipNumber,
        metadata,
      },
    });
  }

  private async needBedPermission(actor: IpdActor): Promise<void> {
    if (!(await this.access.can(IPD_PERMISSIONS.bedsAllot, actor.branchId, IPD_MODULE))) {
      throw ipdError(403, 'FORBIDDEN');
    }
  }

  /** Active doctors of the branch and saved outside doctors, to choose the admitting consultant. */
  async doctors(actor: IpdActor) {
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.doctorProfile.findMany({
        where: {
          tenantId: actor.tenantId,
          active: true,
          user: {
            isActive: true,
            userBranches: { some: { branchId: actor.branchId, isActive: true } },
          },
        },
        include: { user: { select: { displayName: true } } },
        orderBy: { code: 'asc' },
      });
      const outside = await tx.ipdVisitingDoctor.findMany({
        where: { tenantId: actor.tenantId, active: true },
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      const signers = await visitingSigners(
        tx,
        actor,
        outside.map((d) => d.id),
      );
      return {
        items: [
          ...rows.map((d) => ({ id: d.id, name: staffName(d), department: d.department })),
          ...outside.map((d) => ({
            id: d.id,
            name: visitingName(d.name),
            department: null,
            visiting: true,
            ...(signers.has(d.id) ? {} : { cannotSign: true }),
          })),
        ],
      };
    });
  }

  /**
   * Room categories and the wards in use with the state of each bed, and no patient at all: for the bed
   * picker and the category filter (opening it is not opening the bed board).
   */
  async rooms(actor: IpdActor) {
    const branch = { tenantId: actor.tenantId, branchId: actor.branchId };
    return this.tenantDb.withTenant(async (tx) => {
      const [categories, wards] = await Promise.all([
        tx.ipdRoomCategory.findMany({
          where: { ...branch, removedAt: null },
          orderBy: { name: 'asc' },
          select: { id: true, name: true },
        }),
        tx.ipdWard.findMany({
          where: { ...branch, isActive: true, removedAt: null },
          include: {
            beds: {
              where: { isActive: true, removedAt: null },
              orderBy: { bedNo: 'asc' },
              include: { assignments: { where: { toAt: null }, select: { id: true } } },
            },
          },
        }),
      ]);
      wards.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      return {
        categories,
        wards: wards.map((w) => ({
          id: w.id,
          name: w.name,
          categoryId: w.categoryId,
          gender: w.gender,
          beds: w.beds.map((b) => ({
            id: b.id,
            bedNo: b.bedNo,
            status: b.assignments.length ? 'OCCUPIED' : b.cleaningSince ? 'CLEANING' : 'AVAILABLE',
          })),
        })),
      };
    });
  }

  /**
   * The rate per day in force today for each room category of the branch: reception explains the rooms to the
   * family. Rates only, no patient and no bed.
   */
  async roomRates(actor: IpdActor) {
    const branch = { tenantId: actor.tenantId, branchId: actor.branchId };
    return this.tenantDb.withTenant(async (tx) => {
      const today = localDate(this.clock.now(), await this.zone(tx, actor.tenantId));
      const categories = await tx.ipdRoomCategory.findMany({
        where: { ...branch, removedAt: null },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          rates: {
            where: { effectiveFrom: { lte: asDate(today) } },
            orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
            take: 1,
            select: { ratePaise: true },
          },
        },
      });
      return {
        items: categories.map((c) => ({
          categoryId: c.id,
          name: c.name,
          ratePaise: c.rates[0]?.ratePaise ?? null,
        })),
      };
    });
  }

  private result(row: IpdAdmission) {
    return { id: row.id, ipNumber: row.ipNumber };
  }

  private async replay(tx: TenantTx, actor: IpdActor, key: string, patientId: string) {
    const found = await tx.ipdAdmission.findFirst({
      where: { tenantId: actor.tenantId, idempotencyKey: key },
    });
    if (!found) return null;
    if (found.patientId !== patientId || found.branchId !== actor.branchId) {
      return conflict('REQUEST_KEY_REUSED');
    }
    return this.result(found);
  }

  /** An active doctor who may be chosen here, staff or outside, or a refusal. */
  private async needDoctor(tx: TenantTx, actor: IpdActor, id: string) {
    const doctor = await findDoctor(tx, actor, id);
    return doctor ?? invalid('consultantId', 'DOCTOR_UNKNOWN');
  }

  /** A phone number of an active outside doctor: refused, naming the one to choose instead. */
  private async refuseSamePhone(tx: TenantTx, actor: IpdActor, phone: string): Promise<void> {
    const found = await tx.ipdVisitingDoctor.findFirst({
      where: { tenantId: actor.tenantId, phone, active: true },
      select: { id: true, name: true },
    });
    if (found) {
      throw ipdError(409, IpdErrorCode.CONFLICT, {
        reason: 'VISITING_PHONE_TAKEN',
        doctorId: found.id,
        doctorName: visitingName(found.name),
      });
    }
  }

  /** Save a new outside doctor in the same transaction as the admission, so a retry saves him once. */
  private async addOutside(tx: TenantTx, actor: IpdActor, input: OutsideDoctor, now: Date) {
    await this.refuseSamePhone(tx, actor, input.phone);
    const row = await tx.ipdVisitingDoctor.create({
      data: { ...input, tenantId: actor.tenantId, createdBy: actor.userId, createdAt: now },
    });
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action: IPD_AUDIT.visitingDoctorCreate,
        entityType: 'ipd_visiting_doctor',
        entityId: row.id,
        metadata: {},
      },
    });
    return { doctorProfileId: null, visitingDoctorId: row.id };
  }

  private async hasActive(tx: TenantTx, tenantId: string, patientId: string): Promise<boolean> {
    const found = await tx.ipdAdmission.findFirst({
      where: { tenantId, patientId, status: active() },
      select: { id: true },
    });
    return found !== null;
  }

  /** An admission or a move may be dated back only as far as the hospital's own number of days. */
  private async needRecentEnough(
    tx: TenantTx,
    actor: IpdActor,
    field: string,
    at: Date | null,
    now: Date,
  ): Promise<void> {
    if (!at) return;
    withinBackDays(field, at, now, await readHospitalNumber(tx, actor.tenantId, BACKDATE_DAYS));
  }

  /** Admit a patient, with a bed or on the waiting list. The IP number is given here and only here. */
  async admit(actor: IpdActor, body: unknown) {
    const now = this.clock.now();
    const { bedId, admittedAt, idempotencyKey, outsideDoctor, consultantId, ...input } =
      parseAdmission(body, now);
    if (bedId) await this.needBedPermission(actor);
    const at = admittedAt ?? now;
    try {
      return await this.tenantDb.withTenant(
        async (tx) => {
          const again = await this.replay(tx, actor, idempotencyKey, input.patientId);
          if (again) return again;
          // after the replay: a press repeated after the number was lowered still gets its admission
          await this.needRecentEnough(tx, actor, 'admittedAt', admittedAt, now);
          const patient = await tx.patient.findFirst({
            where: { id: input.patientId, tenantId: actor.tenantId, isActive: true },
          });
          if (!patient) return invalid('patientId', 'PATIENT_UNKNOWN');
          const chosen = consultantId ? await this.needDoctor(tx, actor, consultantId) : null;
          if (await this.hasActive(tx, actor.tenantId, patient.id)) {
            return conflict('PATIENT_ALREADY_ADMITTED');
          }
          const taken = bedId
            ? await takeBed(tx, actor, { bedId, gender: patient.gender, from: at, now })
            : null;
          const doctor = chosen ?? (await this.addOutside(tx, actor, outsideDoctor!, now));
          // last: the number series row is held until this transaction ends
          const number = await this.allocate(tx, actor.tenantId, now);
          const row = await tx.ipdAdmission.create({
            data: {
              ...input,
              ...columnsOf(doctor),
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              ipNumber: number,
              admittedAt: taken?.from ?? at,
              idempotencyKey,
              createdBy: actor.userId,
              createdAt: now,
            },
          });
          if (bedId && taken) {
            await tx.ipdBedAssignment.create({
              data: {
                tenantId: actor.tenantId,
                branchId: actor.branchId,
                admissionId: row.id,
                bedId,
                categoryId: taken.categoryId,
                fromAt: taken.from,
                createdBy: actor.userId,
              },
            });
          }
          await this.audit(tx, actor, IPD_AUDIT.admissionCreate, row, { bed: bedId !== null });
          return this.result(row);
        },
        { timeoutMs: 15_000 },
      );
    } catch (error) {
      const unique = isUniqueViolation(error);
      const refused = error instanceof HttpException && error.getStatus() === 409;
      if (!unique && !refused) throw error;
      // two requests at once: a repeat of the one that won answers what it made
      return this.tenantDb.withTenant(async (tx) => {
        const again = await this.replay(tx, actor, idempotencyKey, input.patientId);
        if (again) return again;
        if (!unique) throw error;
        if (await this.hasActive(tx, actor.tenantId, input.patientId)) {
          return conflict('PATIENT_ALREADY_ADMITTED');
        }
        if (outsideDoctor) await this.refuseSamePhone(tx, actor, outsideDoctor.phone);
        return conflict('BED_TAKEN');
      });
    }
  }

  private async allocate(tx: TenantTx, tenantId: string, now: Date): Promise<string> {
    try {
      return (await this.numbering.allocate({ tenantId, series: IP_SERIES, tx, now })).formatted;
    } catch (error) {
      if (error instanceof Error && /^No number_series_settings/.test(error.message)) {
        return conflict('NUMBER_SERIES_NOT_CONFIGURED');
      }
      throw error;
    }
  }

  /** The admission row of this branch that has not ended, locked until the transaction ends. */
  async lockActive(tx: TenantTx, actor: IpdActor, id: string) {
    const where = { id, tenantId: actor.tenantId, branchId: actor.branchId };
    const locked = await tx.ipdAdmission.updateMany({
      where: { ...where, status: active() },
      data: { updatedAt: this.clock.now() },
    });
    if (locked.count !== 1) {
      const over = await tx.ipdAdmission.findFirst({ where, select: { status: true } });
      if (over?.status === 'CANCELLED') return conflict('ADMISSION_CANCELLED');
      return notFound();
    }
    return tx.ipdAdmission.findFirstOrThrow({
      where,
      include: {
        patient: { select: { gender: true } },
        assignments: { where: { toAt: null } },
      },
    });
  }

  private async move<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T> {
    try {
      return await this.tenantDb.withTenant(fn, { timeoutMs: 15_000 });
    } catch (error) {
      if (isUniqueViolation(error)) return conflict('BED_TAKEN');
      throw error;
    }
  }

  /** Give a bed to a patient who is waiting for one. */
  async allot(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const input = parseAllot(body, now);
    return this.move(async (tx) => {
      const admission = await this.lockActive(tx, actor, id);
      if (admission.assignments.length > 0) return conflict('ALREADY_IN_A_BED');
      await this.needRecentEnough(tx, actor, 'at', input.at, now);
      const admitted = admittedTime(admission);
      const from = notBefore(input.at ?? now, admitted);
      if (from < admitted) return invalid('at', 'BEFORE_ADMISSION');
      const taken = await takeBed(tx, actor, {
        bedId: input.bedId,
        gender: admission.patient.gender,
        from,
        now,
      });
      // dated at the recorded time, a first bed also carries the days a correction added before it
      if (
        admitted < admission.admittedAt &&
        taken.from.getTime() === admission.admittedAt.getTime()
      ) {
        await this.freeInFirstBed(
          tx,
          actor,
          id,
          { bedId: input.bedId, fromAt: taken.from },
          admitted,
        );
      }
      await tx.ipdBedAssignment.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admissionId: id,
          bedId: input.bedId,
          categoryId: taken.categoryId,
          fromAt: taken.from,
          createdBy: actor.userId,
        },
      });
      await this.audit(tx, actor, IPD_AUDIT.bedAssignCreate, admission);
      // a bed given from an earlier time changes what past days should carry
      await bringUpToDate(tx, actor, id, now);
      return { id };
    });
  }

  /** Move to another bed: the old assignment ends, a new one starts, the old bed is to be cleaned. */
  async transfer(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const input = parseTransfer(body, now);
    return this.move(async (tx) => {
      const admission = await this.lockActive(tx, actor, id);
      const current = admission.assignments[0];
      if (!current) return conflict('NOT_IN_A_BED');
      if (current.bedId !== input.fromBedId) return conflict('BED_CHANGED');
      if (current.bedId === input.bedId) return conflict('SAME_BED');
      await this.needRecentEnough(tx, actor, 'at', input.at, now);
      const at = notBefore(input.at ?? now, current.fromAt);
      if (at < current.fromAt || at < admittedTime(admission)) {
        return invalid('at', 'BEFORE_LAST_MOVE');
      }
      const taken = await takeBed(tx, actor, {
        bedId: input.bedId,
        gender: admission.patient.gender,
        from: at,
        now,
      });
      // a move recorded late to a cheaper room takes charges away: the discounts given must still fit
      const before = await totalsOf(tx, actor.tenantId, id);
      await tx.ipdBedAssignment.update({
        where: { id: current.id },
        data: { toAt: taken.from, endedBy: actor.userId },
      });
      await tx.ipdBed.updateMany({
        where: { id: current.bedId, tenantId: actor.tenantId },
        data: { cleaningSince: now },
      });
      await tx.ipdBedAssignment.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admissionId: id,
          bedId: input.bedId,
          categoryId: taken.categoryId,
          fromAt: taken.from,
          reason: input.reason,
          createdBy: actor.userId,
        },
      });
      await this.audit(tx, actor, IPD_AUDIT.transferCreate, admission);
      await bringUpToDate(tx, actor, id, now);
      await assertDiscountsStillCovered(tx, actor.tenantId, id, before);
      return { id };
    });
  }

  private async record(
    tx: TenantTx,
    actor: IpdActor,
    admissionId: string,
    changes: Change[],
    reason: string | null,
    now: Date,
  ): Promise<void> {
    await tx.ipdAdmissionChange.create({
      data: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        admissionId,
        changes,
        reason,
        changedBy: actor.userId,
        changedAt: now,
      },
    });
  }

  /** Correct the details typed at admission. The old values stay in the history. */
  async edit(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const { version, details } = parseDetails(body);
    const { outsideDoctor, consultantId, ...rest } = details;
    const phone = outsideDoctor?.phone;
    const run = () =>
      this.tenantDb.withTenant(async (tx) => {
        const admission = await this.lockActive(tx, actor, id);
        if (admission.detailsVersion !== version) return conflict('DETAILS_CHANGED');
        // the billing type has its own window, which asks why
        if (rest.isInsured !== admission.isInsured) return conflict('BILLING_TYPE_ELSEWHERE');
        const current = consultantKey(admission);
        // a doctor who has since left stays on the admission; only a new choice is checked
        const doctor = outsideDoctor
          ? await this.addOutside(tx, actor, outsideDoctor, now)
          : consultantId === current
            ? null
            : await this.needDoctor(tx, actor, consultantId!);
        const before = { ...admission, consultantId: current };
        const after = { ...rest, consultantId: doctor ? doctorKey(doctor) : current };
        const changes: Change[] = (Object.keys(DETAIL_NAMES) as (keyof typeof DETAIL_NAMES)[])
          .filter((key) => before[key] !== after[key])
          .map((key) => ({ field: DETAIL_NAMES[key], old: before[key], new: after[key] }));
        if (changes.length === 0) return invalid('version', 'NOTHING_TO_CHANGE');
        await tx.ipdAdmission.update({
          where: { id },
          data: {
            ...rest,
            ...(doctor ? columnsOf(doctor) : {}),
            detailsVersion: { increment: 1 },
          },
        });
        await this.record(tx, actor, id, changes, null, now);
        await this.audit(tx, actor, IPD_AUDIT.admissionUpdate, admission, {
          fields: changes.map((c) => c.field),
        });
        return { id };
      });
    try {
      return await run();
    } catch (error) {
      if (!isUniqueViolation(error) || !phone) throw error;
      await this.tenantDb.withTenant((tx) => this.refuseSamePhone(tx, actor, phone));
      throw error;
    }
  }

  /**
   * Change the billing type after admission, with why. No charge depends on the type today, so nothing is
   * posted or reversed; the discharge day will follow the type in force at discharge.
   */
  async changeBilling(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const { version, billing, reason } = parseBilling(body);
    return this.move(async (tx) => {
      const admission = await this.lockActive(tx, actor, id);
      if (admission.detailsVersion !== version) return conflict('DETAILS_CHANGED');
      if (billing.isInsured === admission.isInsured) {
        return invalid('insured', 'NOTHING_TO_CHANGE');
      }
      const changes: Change[] = (Object.keys(billing) as (keyof typeof billing)[])
        .filter((key) => admission[key] !== billing[key])
        .map((key) => ({ field: DETAIL_NAMES[key], old: admission[key], new: billing[key] }));
      await tx.ipdAdmission.update({
        where: { id },
        data: { ...billing, detailsVersion: { increment: 1 } },
      });
      await this.record(tx, actor, id, changes, reason, now);
      await this.audit(tx, actor, IPD_AUDIT.billingChange, admission, {
        fields: changes.map((c) => c.field),
      });
      return { id };
    });
  }

  /**
   * The days before a bed row are charged to the first bed when the patient went straight into it (see
   * bedOfDay). So an earlier time may not reach into another patient's stay in that bed, by any amount; leaving
   * at exactly that time is fine, and a time typed in the same minute means that moment. A cancelled admission
   * was entered in error: nobody was there. No new stay can appear before ours meanwhile (see takeBed), and
   * cleaning and switched-off times have no history to check.
   */
  private async freeInFirstBed(
    tx: TenantTx,
    actor: IpdActor,
    admissionId: string,
    first: { bedId: string; fromAt: Date },
    at: Date,
  ): Promise<Date> {
    // two stays starting at the same instant look at each other's correction: one of them goes first
    await tx.ipdBed.updateMany({
      where: { id: first.bedId, tenantId: actor.tenantId, branchId: actor.branchId },
      data: { updatedAt: this.clock.now() },
    });
    const last = await tx.ipdBedAssignment.findFirst({
      where: {
        tenantId: actor.tenantId,
        bedId: first.bedId,
        admissionId: { not: admissionId },
        admission: { status: { not: 'CANCELLED' } },
        // a stay that starts at the same instant counts only when it already has earlier days here
        OR: [
          { fromAt: { lt: first.fromAt } },
          {
            fromAt: first.fromAt,
            admission: { admittedAt: first.fromAt, correctedAdmittedAt: { lt: first.fromAt } },
          },
        ],
      },
      orderBy: { toAt: { sort: 'desc', nulls: 'first' } },
      select: { toAt: true },
    });
    if (!last) return at;
    if (!last.toAt) return conflict('BED_NOT_FREE_THEN');
    const from = notBefore(at, last.toAt);
    return from < last.toAt ? conflict('BED_NOT_FREE_THEN') : from;
  }

  /**
   * Say when the patient was really admitted. The recorded time and the bed history stay as they are;
   * the correction may not pass the first bed move, nor go back further than the hospital's days before the
   * admission was entered, nor charge a bed another patient had, nor take charges away from under the discounts given.
   */
  async correctTime(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const input = parseTimeCorrection(body, now);
    return this.move(async (tx) => {
      const admission = await this.lockActive(tx, actor, id);
      if (admission.detailsVersion !== input.version) return conflict('DETAILS_CHANGED');
      const before = admittedTime(admission);
      let at = notBefore(input.at, admission.admittedAt);
      const days = await readHospitalNumber(tx, actor.tenantId, BACKDATE_DAYS);
      const zone = await this.zone(tx, actor.tenantId);
      withinCorrectionDays(at, admission.createdAt, days, zone);
      if (at.getTime() === before.getTime()) return invalid('at', 'NOTHING_TO_CHANGE');
      const first = await tx.ipdBedAssignment.findFirst({
        where: { tenantId: actor.tenantId, admissionId: id },
        orderBy: [{ fromAt: 'asc' }, { createdAt: 'asc' }],
        select: { bedId: true, fromAt: true, toAt: true },
      });
      const straightIntoBed = first?.fromAt.getTime() === admission.admittedAt.getTime();
      if (first && straightIntoBed && at < admission.admittedAt && at < before) {
        at = await this.freeInFirstBed(tx, actor, id, first, at);
        if (at.getTime() === before.getTime()) return invalid('at', 'NOTHING_TO_CHANGE');
      }
      // someone who waited was admitted before the bed was given, never after it
      if (first && first.fromAt > admission.admittedAt && at > first.fromAt) {
        return invalid('at', 'AFTER_BED_GIVEN');
      }
      if (first?.toAt && at > first.toAt) return invalid('at', 'AFTER_FIRST_MOVE');
      // a charge a person or the tally dated cannot end up before the admission
      const from = localDate(at, zone);
      const charges = liveCharges(await chargesOf(tx, actor.tenantId, id));
      if (
        charges.some((c) => c.source !== 'DAILY' && c.chargeDate.toISOString().slice(0, 10) < from)
      ) {
        return invalid('at', 'CHARGES_BEFORE_TIME');
      }
      // nor a tally entry still waiting for its signature, which would charge a day before the admission
      const entries = await tx.ipdTallyEntry.findMany({
        where: {
          tenantId: actor.tenantId,
          admissionId: id,
          tallyDate: { lt: asDate(from) },
          signatures: { none: {} },
        },
        select: { id: true, reversesId: true },
      });
      if ((await signableOf(tx, actor.tenantId, entries)).length > 0) {
        return invalid('at', 'TALLY_BEFORE_TIME');
      }
      const totals = await totalsOf(tx, actor.tenantId, id);
      await tx.ipdAdmission.update({
        where: { id },
        data: { correctedAdmittedAt: at, detailsVersion: { increment: 1 } },
      });
      const change = { field: 'admittedAt', old: before.toISOString(), new: at.toISOString() };
      await this.record(tx, actor, id, [change], input.reason, now);
      await this.audit(tx, actor, IPD_AUDIT.admissionTimeUpdate, admission);
      await bringUpToDate(tx, actor, id, now);
      await assertDiscountsStillCovered(tx, actor.tenantId, id, totals);
      return { id };
    });
  }

  /**
   * "Admitted in error": the admission stays, marked cancelled with who and why, its IP number is not
   * used again, and the bed goes to cleaning.
   *
   * Allowed only while no discount and no hand-entered or tally charge stands on it (system daily charges
   * are taken back here). Whoever adds a table that points at an admission (deposits, sheets) adds its
   * check here (a test lists them).
   */
  async cancel(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const { reason } = parseCancel(body);
    return this.move(async (tx) => {
      const admission = await this.lockActive(tx, actor, id);
      await this.cancelLocked(tx, actor, admission, reason, now);
      return { id };
    });
  }

  /**
   * The cancel itself, for an admission already locked by lockActive: in one step, or on the approval of a
   * request (which has written its decision first). A request still waiting is closed with it.
   */
  async cancelLocked(
    tx: TenantTx,
    actor: IpdActor,
    admission: { id: string; ipNumber: string; assignments: IpdBedAssignment[] },
    reason: string,
    now: Date,
  ): Promise<void> {
    const { id } = admission;
    // only system daily charges may be on it; they are taken back before the admission closes
    await assertCancellable(tx, actor.tenantId, id);
    await reverseDailyCharges(tx, actor, id, now);
    const current = admission.assignments[0];
    if (current) {
      await tx.ipdBedAssignment.update({
        where: { id: current.id },
        data: { toAt: current.fromAt > now ? current.fromAt : now, endedBy: actor.userId },
      });
      await tx.ipdBed.updateMany({
        where: { id: current.bedId, tenantId: actor.tenantId },
        data: { cleaningSince: now },
      });
    }
    await tx.ipdAdmission.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        cancelledAt: now,
        cancelledBy: actor.userId,
        cancelReason: reason,
      },
    });
    // the database grants this login these columns of the table and no others
    await tx.ipdCancelRequest.updateMany({
      where: { tenantId: actor.tenantId, admissionId: id, status: 'REQUESTED' },
      // requests about an order too: by now no order waits
      data: { status: 'CLOSED', decidedBy: actor.userId, decidedAt: now },
    });
    await this.audit(tx, actor, IPD_AUDIT.admissionCancel, admission, {
      bed: current !== undefined,
    });
  }

  async markCleaned(actor: IpdActor, bedId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const where = { id: bedId, tenantId: actor.tenantId, branchId: actor.branchId };
      const bed = await tx.ipdBed.findFirst({ where: { ...where, removedAt: null } });
      if (!bed) return notFound();
      const changed = await tx.ipdBed.updateMany({
        where: { ...where, cleaningSince: { not: null } },
        data: { cleaningSince: null },
      });
      if (changed.count !== 1) return conflict('NOT_BEING_CLEANED');
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: IPD_AUDIT.bedCleanedUpdate,
          entityType: 'ipd_bed',
          entityId: bedId,
          metadata: {},
        },
      });
      return { id: bedId };
    });
  }

  async list(actor: IpdActor, filter: AdmissionFilter) {
    const q = filter.q.trim().slice(0, ADMISSION_LIMITS.searchMax);
    // money only for who may see charges: a nurse or doctor gets the list without it
    const money = await this.access.can(IPD_PERMISSIONS.chargesRead, actor.branchId, IPD_MODULE);
    const open: Prisma.IpdBedAssignmentWhereInput = { toAt: null };
    const where: Prisma.IpdAdmissionWhereInput = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      ...(filter.status === 'in' ? { status: active() } : {}),
      ...(filter.status === 'discharged' ? { status: 'DISCHARGED' } : {}),
      ...(filter.consultantId
        ? {
            AND: [
              {
                OR: [
                  { consultantId: filter.consultantId },
                  { visitingConsultantId: filter.consultantId },
                ],
              },
            ],
          }
        : {}),
      ...(filter.insured === null ? {} : { isInsured: filter.insured }),
      ...(filter.categoryId
        ? { assignments: { some: { ...open, categoryId: filter.categoryId } } }
        : {}),
      ...(q
        ? {
            OR: [
              { patient: { name: { contains: q, mode: 'insensitive' } } },
              { ipNumber: { contains: q, mode: 'insensitive' } },
              ...bedSearch(q).map((bed) => ({ assignments: { some: { ...open, bed } } })),
            ],
          }
        : {}),
    };
    return this.tenantDb.withTenant(async (tx) => {
      const [total, insuredInHospital, rows] = await Promise.all([
        tx.ipdAdmission.count({ where }),
        // the tile: insured patients in hospital now, whatever the list is filtered to
        tx.ipdAdmission.count({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            status: active(),
            isInsured: true,
          },
        }),
        tx.ipdAdmission.findMany({
          where,
          include: { ...PEOPLE, assignments: { where: open, include: BED_INCLUDE } },
          orderBy: [{ effectiveAdmittedAt: 'desc' }, { id: 'desc' }],
          skip: (filter.page - 1) * ADMISSION_LIMITS.pageSize,
          take: ADMISSION_LIMITS.pageSize,
        }),
      ]);
      const alerted = money
        ? await alertedAdmissions(
            tx,
            actor,
            rows.filter((r) => !OVER.includes(r.status)).map((r) => r.id),
            this.clock.now(),
            await this.zone(tx, actor.tenantId),
          )
        : null;
      const held = money
        ? await heldByAdmission(
            tx,
            actor.tenantId,
            rows.map((r) => r.id),
          )
        : null;
      return {
        total,
        insuredInHospital,
        ...(money
          ? { depositsHeldPaise: await returnableDeposits(tx, actor.tenantId, [actor.branchId]) }
          : {}),
        page: filter.page,
        pageSize: ADMISSION_LIMITS.pageSize,
        items: rows.map((r) => ({
          id: r.id,
          ipNumber: r.ipNumber,
          patientName: r.patient.name,
          uhid: r.patient.uhid,
          consultantName: consultantName(r),
          admittedAt: admittedTime(r),
          status: r.status,
          insured: r.isInsured,
          bed: r.assignments[0] ? bedView(r.assignments[0]) : null,
          ...(held ? { depositPaise: held.get(r.id) ?? 0 } : {}),
          ...(alerted ? { billAlert: alerted.has(r.id) } : {}),
        })),
      };
    });
  }

  /** The patient file overview: header, admission details and bed history. */
  async detail(actor: IpdActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const row = await tx.ipdAdmission.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
        include: {
          ...PEOPLE,
          assignments: { include: BED_INCLUDE, orderBy: [{ fromAt: 'asc' }, { createdAt: 'asc' }] },
          canceller: { select: { displayName: true } },
          cancelRequests: {
            // the admission's own; an order shows its request on the Orders tab
            where: { ipdOrderId: null },
            include: {
              requester: { select: { displayName: true } },
              decider: { select: { displayName: true } },
            },
            orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
          },
          changes: {
            include: { author: { select: { displayName: true } } },
            orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
          },
        },
      });
      if (!row) return notFound();
      this.activity.label(row.ipNumber);
      const today = localDate(this.clock.now(), await this.zone(tx, actor.tenantId));
      const pendingOrders = await tx.ipdOrder.count({
        where: pendingOrderWhere({ tenantId: actor.tenantId, admissionId: id }),
      });
      const born = row.patient.dateOfBirth;
      const [year, month, day] = today.split('-').map(Number) as [number, number, number];
      const current = row.assignments.find((a) => a.toAt === null);
      const changes = row.changes.map((c) => ({ ...c, list: c.changes as Change[] }));
      const doctorIds = changes
        .flatMap((c) => c.list.filter((x) => x.field === 'consultant'))
        .flatMap((x) => [String(x.old), String(x.new)]);
      const [doctors, outside] = doctorIds.length
        ? await Promise.all([
            tx.doctorProfile.findMany({
              where: { tenantId: actor.tenantId, id: { in: doctorIds } },
              include: { user: { select: { displayName: true } } },
            }),
            tx.ipdVisitingDoctor.findMany({
              where: { tenantId: actor.tenantId, id: { in: doctorIds } },
              select: { id: true, name: true },
            }),
          ])
        : [[], []];
      const doctorNames = new Map([
        ...doctors.map((d) => [d.id, staffName(d)] as const),
        ...outside.map((d) => [d.id, visitingName(d.name)] as const),
      ]);
      const visiting = row.visitingConsultantId;
      const cannotSign = visiting
        ? !(await visitingSigners(tx, actor, [visiting])).has(visiting)
        : false;
      const shown = (x: Change, value: Change['old']) =>
        x.field === 'consultant' ? (doctorNames.get(String(value)) ?? null) : value;
      return {
        id: row.id,
        ipNumber: row.ipNumber,
        status: row.status,
        admittedAt: admittedTime(row),
        recordedAdmittedAt: row.correctedAdmittedAt ? row.admittedAt : null,
        version: row.detailsVersion,
        ...(pendingOrders > 0 ? { pendingOrders } : {}),
        cancelled: row.cancelledAt
          ? {
              at: row.cancelledAt,
              by: row.canceller?.displayName ?? '',
              reason: row.cancelReason ?? '',
            }
          : null,
        /** Requests to cancel, the latest first: the answer is shown to whoever asked. */
        cancelRequests: row.cancelRequests.map((r) => ({
          id: r.id,
          status: r.status,
          reason: r.reason,
          at: r.requestedAt,
          by: r.requester.displayName,
          decidedAt: r.decidedAt,
          decidedBy: r.decider?.displayName ?? null,
          note: r.decisionNote,
        })),
        changes: changes.map((c) => ({
          id: c.id,
          at: c.changedAt,
          by: c.author.displayName,
          reason: c.reason,
          fields: c.list.map((x) => ({
            field: x.field,
            old: shown(x, x.old),
            new: shown(x, x.new),
          })),
        })),
        source: row.source,
        reason: row.reason,
        referredBy: row.referredBy,
        mlc: row.isMlc,
        insured: row.isInsured,
        insurerName: row.insurerName,
        policyNumber: row.policyNumber,
        attender: {
          name: row.attenderName,
          relation: row.attenderRelation,
          phone: row.attenderPhone,
          address: row.attenderAddress,
        },
        patient: {
          id: row.patient.id,
          name: row.patient.name,
          uhid: row.patient.uhid,
          gender: row.patient.gender,
          ageYears: born
            ? ageParts(
                {
                  year: born.getUTCFullYear(),
                  month: born.getUTCMonth() + 1,
                  day: born.getUTCDate(),
                },
                { year, month, day },
              ).years
            : null,
          phone: row.patient.phone,
        },
        consultantId: consultantKey(row),
        consultantName: consultantName(row),
        // an outside consultant with no working login: his visits cannot be signed or billed
        ...(cannotSign ? { consultantCannotSign: true } : {}),
        bed: current ? bedView(current) : null,
        history: row.assignments.map((a) => ({
          ...bedView(a),
          id: a.id,
          from: a.fromAt,
          to: a.toAt,
          reason: a.reason,
        })),
      };
    });
  }

  /** Simple counts of the branch for the Inpatient dashboard. */
  async dashboard(actor: IpdActor) {
    const branch = { tenantId: actor.tenantId, branchId: actor.branchId };
    const may = (code: string) => this.access.can(code, actor.branchId, IPD_MODULE);
    // each extra figure goes only to who may act on it
    const [seesMoney, writesTally, signsTally, waitingFor, raises, reads, sheets] =
      await Promise.all([
        may(IPD_PERMISSIONS.chargesRead),
        may(IPD_PERMISSIONS.tallyWrite),
        may(IPD_PERMISSIONS.tallySign),
        // the same numbers as the bell and the Home dashboard
        this.waitingService.counts(actor),
        may(IPD_PERMISSIONS.ordersRaise),
        may(IPD_PERMISSIONS.admissionsRead),
        may(IPD_PERMISSIONS.sheetsRead),
      ]);
    return this.tenantDb.withTenant(async (tx) => {
      // a doctor who signs is counted their own days, which the signing screen lists; others the branch's
      const own = signsTally
        ? await tx.doctorProfile.findFirst({
            where: { tenantId: actor.tenantId, userId: actor.userId, active: true },
            select: { id: true },
          })
        : null;
      const zone = await this.zone(tx, actor.tenantId);
      const today = localDate(this.clock.now(), zone);
      const startOfDay = startOfLocalDay(today, zone);
      // today and the six days before it, on the hospital's calendar
      const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
      const usable = { ...branch, isActive: true, removedAt: null, ward: { isActive: true } };
      const [beds, inUse, cleaning, admittedToday, waiting, recent] = await Promise.all([
        tx.ipdBed.count({ where: usable }),
        tx.ipdBedAssignment.count({ where: { ...branch, toAt: null } }),
        tx.ipdBed.count({ where: { ...usable, cleaningSince: { not: null } } }),
        tx.ipdAdmission.count({
          where: {
            ...branch,
            status: { not: 'CANCELLED' },
            effectiveAdmittedAt: { gte: startOfDay },
          },
        }),
        tx.ipdAdmission.count({
          where: { ...branch, status: active(), assignments: { none: { toAt: null } } },
        }),
        tx.ipdAdmission.findMany({
          where: {
            ...branch,
            status: { not: 'CANCELLED' },
            effectiveAdmittedAt: { gte: startOfLocalDay(week[0]!, zone) },
          },
          select: { effectiveAdmittedAt: true },
        }),
      ]);
      const perDay = new Map<string, number>();
      for (const a of recent) {
        const day = localDate(a.effectiveAdmittedAt!, zone);
        perDay.set(day, (perDay.get(day) ?? 0) + 1);
      }
      return {
        bedsInUse: inUse,
        free: beds - inUse - cleaning,
        cleaning,
        admittedToday,
        waiting,
        // counts only, no patient
        admissionsByDay: week.map((date) => ({ date, count: perDay.get(date) ?? 0 })),
        ...(seesMoney ? { money: await moneyToday(tx, branch, startOfDay) } : {}),
        ...waitingFor,
        ...(await orderFigures(tx, branch, this.clock.now(), {
          raises,
          // the files are named only for who may open them
          links: reads,
          reports: reads && sheets,
        })),
        ...(writesTally || signsTally
          ? {
              ...(await tallyDaysToSign(tx, actor, branch, own?.id)),
              tallyDaysMine: own !== null,
            }
          : {}),
      };
    });
  }
}
