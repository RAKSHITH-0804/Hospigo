import { HttpException, Inject, Injectable } from '@nestjs/common';
import { ageParts } from '../../common/age';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import type { IpdAdmission, Prisma } from '../../generated/prisma';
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
  parseTransfer,
} from './ipd-admission.rules';
import { takeBed } from './ipd-beds';
import { conflict, invalid, ipdError, isUniqueViolation, notFound } from './ipd-errors';
import { IPD_AUDIT, IPD_MODULE, IPD_PERMISSIONS } from './ipd.config';

const ENDED = 'DISCHARGED';

export type AdmissionFilter = {
  status: 'in' | 'discharged' | 'all';
  consultantId: string | null;
  categoryId: string | null;
  q: string;
  page: number;
};

/** The open bed of an admission, with what a screen needs to name it. */
const BED_INCLUDE = {
  category: { select: { name: true } },
  bed: {
    include: {
      ward: { include: { beds: { where: { removedAt: null }, select: { id: true } } } },
    },
  },
} satisfies Prisma.IpdBedAssignmentInclude;

type AssignmentRow = Prisma.IpdBedAssignmentGetPayload<{ include: typeof BED_INCLUDE }>;

const bedView = (a: AssignmentRow) => ({
  bedId: a.bedId,
  wardName: a.bed.ward.name,
  bedNo: a.bed.bedNo,
  bedsInWard: a.bed.ward.beds.length,
  categoryName: a.category.name,
});

const PEOPLE = {
  patient: true,
  consultant: { include: { user: { select: { displayName: true } } } },
} satisfies Prisma.IpdAdmissionInclude;

type PeopleRow = Prisma.IpdAdmissionGetPayload<{ include: typeof PEOPLE }>;

const consultantName = (c: PeopleRow['consultant']) => c.printedName ?? c.user.displayName;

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

/** Admissions of the active branch: admit, give a bed, move, and read. No money and no discharge yet. */
@Injectable()
export class IpdAdmissionsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly numbering: NumberSeriesService,
    private readonly activity: ActivityService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async zone(tx: TenantTx, tenantId: string): Promise<string> {
    const opd = await tx.opdSettings.findUnique({ where: { tenantId } });
    return opd?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone;
  }

  private async audit(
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

  /** Active doctors of the branch, to choose the admitting consultant. */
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
      return {
        items: rows.map((d) => ({
          id: d.id,
          name: consultantName(d),
          department: d.department,
        })),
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

  private async hasActive(tx: TenantTx, tenantId: string, patientId: string): Promise<boolean> {
    const found = await tx.ipdAdmission.findFirst({
      where: { tenantId, patientId, status: { not: ENDED } },
      select: { id: true },
    });
    return found !== null;
  }

  /** Admit a patient, with a bed or on the waiting list. The IP number is given here and only here. */
  async admit(actor: IpdActor, body: unknown) {
    const now = this.clock.now();
    const { bedId, admittedAt, idempotencyKey, ...input } = parseAdmission(body, now);
    if (bedId) await this.needBedPermission(actor);
    const at = admittedAt ?? now;
    try {
      return await this.tenantDb.withTenant(
        async (tx) => {
          const again = await this.replay(tx, actor, idempotencyKey, input.patientId);
          if (again) return again;
          const patient = await tx.patient.findFirst({
            where: { id: input.patientId, tenantId: actor.tenantId, isActive: true },
          });
          if (!patient) return invalid('patientId', 'PATIENT_UNKNOWN');
          const doctor = await tx.doctorProfile.findFirst({
            where: {
              id: input.consultantId,
              tenantId: actor.tenantId,
              active: true,
              user: {
                isActive: true,
                userBranches: { some: { branchId: actor.branchId, isActive: true } },
              },
            },
            select: { id: true },
          });
          if (!doctor) return invalid('consultantId', 'DOCTOR_UNKNOWN');
          if (await this.hasActive(tx, actor.tenantId, patient.id)) {
            return conflict('PATIENT_ALREADY_ADMITTED');
          }
          const taken = bedId
            ? await takeBed(tx, actor, { bedId, gender: patient.gender, from: at, now })
            : null;
          // last: the number series row is held until this transaction ends
          const number = await this.allocate(tx, actor.tenantId, now);
          const row = await tx.ipdAdmission.create({
            data: {
              ...input,
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              ipNumber: number,
              admittedAt: taken?.from ?? at,
              idempotencyKey,
              createdBy: actor.userId,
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
  private async lockActive(tx: TenantTx, actor: IpdActor, id: string) {
    const where = { id, tenantId: actor.tenantId, branchId: actor.branchId };
    const locked = await tx.ipdAdmission.updateMany({
      where: { ...where, status: { not: ENDED } },
      data: { updatedAt: this.clock.now() },
    });
    if (locked.count !== 1) return notFound();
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
      const from = notBefore(input.at ?? now, admission.admittedAt);
      if (from < admission.admittedAt) return invalid('at', 'BEFORE_ADMISSION');
      const taken = await takeBed(tx, actor, {
        bedId: input.bedId,
        gender: admission.patient.gender,
        from,
        now,
      });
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
      const at = notBefore(input.at ?? now, current.fromAt);
      if (at < current.fromAt || at < admission.admittedAt) {
        return invalid('at', 'BEFORE_LAST_MOVE');
      }
      const taken = await takeBed(tx, actor, {
        bedId: input.bedId,
        gender: admission.patient.gender,
        from: at,
        now,
      });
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
      return { id };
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
    const open: Prisma.IpdBedAssignmentWhereInput = { toAt: null };
    const where: Prisma.IpdAdmissionWhereInput = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      ...(filter.status === 'in' ? { status: { not: ENDED } } : {}),
      ...(filter.status === 'discharged' ? { status: ENDED } : {}),
      ...(filter.consultantId ? { consultantId: filter.consultantId } : {}),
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
      const [total, rows] = await Promise.all([
        tx.ipdAdmission.count({ where }),
        tx.ipdAdmission.findMany({
          where,
          include: { ...PEOPLE, assignments: { where: open, include: BED_INCLUDE } },
          orderBy: [{ admittedAt: 'desc' }, { id: 'desc' }],
          skip: (filter.page - 1) * ADMISSION_LIMITS.pageSize,
          take: ADMISSION_LIMITS.pageSize,
        }),
      ]);
      return {
        total,
        page: filter.page,
        pageSize: ADMISSION_LIMITS.pageSize,
        items: rows.map((r) => ({
          id: r.id,
          ipNumber: r.ipNumber,
          patientName: r.patient.name,
          uhid: r.patient.uhid,
          consultantName: consultantName(r.consultant),
          admittedAt: r.admittedAt,
          status: r.status,
          bed: r.assignments[0] ? bedView(r.assignments[0]) : null,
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
        },
      });
      if (!row) return notFound();
      this.activity.label(row.ipNumber);
      const today = localDate(this.clock.now(), await this.zone(tx, actor.tenantId));
      const born = row.patient.dateOfBirth;
      const [year, month, day] = today.split('-').map(Number) as [number, number, number];
      const current = row.assignments.find((a) => a.toAt === null);
      return {
        id: row.id,
        ipNumber: row.ipNumber,
        status: row.status,
        admittedAt: row.admittedAt,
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
        consultantName: consultantName(row.consultant),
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
    return this.tenantDb.withTenant(async (tx) => {
      const zone = await this.zone(tx, actor.tenantId);
      const startOfDay = startOfLocalDay(localDate(this.clock.now(), zone), zone);
      const usable = { ...branch, isActive: true, removedAt: null, ward: { isActive: true } };
      const [beds, inUse, cleaning, admittedToday, waiting] = await Promise.all([
        tx.ipdBed.count({ where: usable }),
        tx.ipdBedAssignment.count({ where: { ...branch, toAt: null } }),
        tx.ipdBed.count({ where: { ...usable, cleaningSince: { not: null } } }),
        tx.ipdAdmission.count({ where: { ...branch, admittedAt: { gte: startOfDay } } }),
        tx.ipdAdmission.count({
          where: { ...branch, status: { not: ENDED }, assignments: { none: { toAt: null } } },
        }),
      ]);
      return { bedsInUse: inUse, free: beds - inUse - cleaning, cleaning, admittedToday, waiting };
    });
  }
}
