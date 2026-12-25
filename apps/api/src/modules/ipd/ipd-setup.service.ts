import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import type { Prisma } from '../../generated/prisma';
import { readHospitalNumber, writeHospitalNumber } from '../../database/hospital-number';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import { localDate } from '../opd-prices/local-date';
import { isSuperAdmin } from '../staff/account-guard';
import type { IpdActor } from './ipd-actor';
import { IpdEarlierResultsService } from './ipd-earlier-results.service';
import { conflict, invalid, ipdError, isUniqueViolation, notFound } from './ipd-errors';
import { IpdOccupancy, type BedScope } from './ipd-occupancy';
import {
  fields,
  parseBedAdd,
  parseBedUpdate,
  parseCategoryCreate,
  parseCategoryUpdate,
  parseRate,
  parseRefundLimit,
  parseSettings,
  parseWardBulk,
  parseWardCreate,
  parseWardUpdate,
  whole,
} from './ipd-setup.rules';
import {
  branchDoctorWhere,
  doctorKey,
  findDoctor,
  visitingName,
  visitingSigners,
} from './ipd-doctors';
import { parseVisitFee } from './ipd-tally.rules';
import { BACKDATE_DAYS, EARLIER_RESULTS, IPD_AUDIT, IPD_LIMITS } from './ipd.config';

const dayOf = (value: Date): string => value.toISOString().slice(0, 10);
const asDate = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

export type RateView = { ratePaise: number; effectiveFrom: string };
export type SettingsView = {
  nursingChargePaise: number;
  dutyDoctorChargePaise: number;
  depositIpdPaise: number;
  depositSurgeryPaise: number;
  billAlertPaise: number;
};

const NO_SETTINGS: SettingsView = {
  nursingChargePaise: 0,
  dutyDoctorChargePaise: 0,
  depositIpdPaise: 0,
  depositSurgeryPaise: 0,
  billAlertPaise: 0,
};

/** IPD setup of the active branch: room categories and rates, wards or rooms, beds and the amounts. */
@Injectable()
export class IpdSetupService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly occupancy: IpdOccupancy,
    private readonly earlier: IpdEarlierResultsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async today(tx: TenantTx, tenantId: string): Promise<string> {
    const opd = await tx.opdSettings.findUnique({ where: { tenantId } });
    return localDate(this.clock.now(), opd?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone);
  }

  private async audit(
    tx: TenantTx,
    actor: IpdActor,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Prisma.InputJsonObject = {},
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action,
        entityType,
        entityId,
        metadata,
      },
    });
  }

  /** A clash with a name or a bed number that is in use answers 409 NAME_USED. */
  private async write<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T> {
    try {
      return await this.tenantDb.withTenant(fn, { timeoutMs: 30_000 });
    } catch (error) {
      if (isUniqueViolation(error)) return conflict('NAME_USED');
      throw error;
    }
  }

  async view(actor: IpdActor) {
    const where = { tenantId: actor.tenantId, branchId: actor.branchId };
    const canEditDays = await this.earlier.canEditDays();
    return this.tenantDb.withTenant(async (tx) => {
      const today = await this.today(tx, actor.tenantId);
      const [categories, wards, settings, doctors, fees, superAdmin] = await Promise.all([
        tx.ipdRoomCategory.findMany({
          where: { ...where, removedAt: null },
          include: { rates: { orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] } },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        }),
        tx.ipdWard.findMany({
          where: { ...where, removedAt: null },
          include: { beds: { where: { removedAt: null }, orderBy: { bedNo: 'asc' } } },
        }),
        tx.ipdSettings.findUnique({ where: { tenantId_branchId: where } }),
        tx.doctorProfile.findMany({
          where: branchDoctorWhere(actor),
          include: { user: { select: { displayName: true } } },
          orderBy: { code: 'asc' },
        }),
        tx.ipdDoctorVisitFee.findMany({
          where,
          orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
        }),
        isSuperAdmin(tx, actor),
      ]);
      const saved = await tx.ipdVisitingDoctor.findMany({
        where: { tenantId: actor.tenantId },
        select: { id: true, name: true, active: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      const outside = saved.filter((d) => d.active);
      const signers = await visitingSigners(
        tx,
        actor,
        outside.map((d) => d.id),
      );
      // P2 before P10
      wards.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      return {
        today,
        categories: categories.map((c) => {
          const rates: RateView[] = c.rates.map((r) => ({
            ratePaise: r.ratePaise,
            effectiveFrom: dayOf(r.effectiveFrom),
          }));
          const current = rates.find((r) => r.effectiveFrom <= today) ?? null;
          // the next change still to come: the earliest future date, and of that date the newest entry
          const future = rates.filter((r) => r.effectiveFrom > today);
          const next = future.find((r) => r.effectiveFrom === future.at(-1)!.effectiveFrom) ?? null;
          return {
            id: c.id,
            name: c.name,
            active: c.isActive,
            ratePaise: current?.ratePaise ?? null,
            next,
            rates,
            wardCount: wards.filter((w) => w.categoryId === c.id).length,
          };
        }),
        wards: wards.map((w) => ({
          id: w.id,
          name: w.name,
          categoryId: w.categoryId,
          gender: w.gender,
          active: w.isActive,
          beds: w.beds.map((b) => ({ id: b.id, bedNo: b.bedNo, active: b.isActive })),
        })),
        settings: settings
          ? {
              nursingChargePaise: settings.nursingChargePaise,
              dutyDoctorChargePaise: settings.dutyDoctorChargePaise,
              depositIpdPaise: settings.depositIpdPaise,
              depositSurgeryPaise: settings.depositSurgeryPaise,
              billAlertPaise: settings.billAlertPaise,
            }
          : NO_SETTINGS,
        /** The most an Admin may refund alone for one admission; the Super Admin sets it. */
        refundAloneLimit: {
          limitPaise: settings?.adminRefundAloneLimitPaise ?? null,
          canEdit: superAdmin,
        },
        /** How far back "Results from before this admission" looks: one number for the hospital. */
        earlierResults: {
          days: await this.earlier.days(tx, actor.tenantId),
          minDays: EARLIER_RESULTS.minDays,
          maxDays: EARLIER_RESULTS.maxDays,
          canEdit: canEditDays,
        },
        /** How far back an admission or a bed move may be dated: one number for the hospital. */
        backDates: {
          days: await readHospitalNumber(tx, actor.tenantId, BACKDATE_DAYS),
          minDays: BACKDATE_DAYS.min,
          maxDays: BACKDATE_DAYS.max,
          canEdit: canEditDays,
        },
        /** True once an outside doctor is saved: the screen then lists them. */
        hasVisitingDoctors: saved.length > 0,
        visitFees: [
          ...doctors.map((d) => ({
            id: d.id,
            name: d.printedName ?? d.user.displayName,
            department: d.department as string | null,
          })),
          ...outside.map((d) => ({
            id: d.id,
            name: visitingName(d.name),
            department: null,
            visiting: true,
            ...(signers.has(d.id) ? {} : { cannotSign: true }),
          })),
        ].map(({ id, ...d }) => {
          const own = fees
            .filter((f) => doctorKey(f) === id)
            .map((f) => ({ feePaise: f.feePaise, effectiveFrom: dayOf(f.effectiveFrom) }));
          const current = own.find((f) => f.effectiveFrom <= today) ?? null;
          const future = own.filter((f) => f.effectiveFrom > today);
          const next = future.find((f) => f.effectiveFrom === future.at(-1)!.effectiveFrom) ?? null;
          return { doctorId: id, ...d, feePaise: current?.feePaise ?? null, next };
        }),
      };
    });
  }

  // ---------------------------------------------------------------- categories and rates

  async createCategory(actor: IpdActor, body: unknown) {
    const input = parseCategoryCreate(body);
    return this.write(async (tx) => {
      const row = await tx.ipdRoomCategory.create({
        data: { tenantId: actor.tenantId, branchId: actor.branchId, name: input.name },
      });
      await tx.ipdRoomRate.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          categoryId: row.id,
          ratePaise: input.ratePaise,
          effectiveFrom: asDate(await this.today(tx, actor.tenantId)),
          createdBy: actor.userId,
        },
      });
      await this.audit(tx, actor, IPD_AUDIT.categoryCreate, 'ipd_room_category', row.id);
      return { id: row.id };
    });
  }

  /** Lock the category row and prove it is in this branch and not removed. */
  private async lockCategory(tx: TenantTx, actor: IpdActor, id: string) {
    const locked = await tx.ipdRoomCategory.updateMany({
      where: { id, tenantId: actor.tenantId, branchId: actor.branchId, removedAt: null },
      data: { updatedAt: this.clock.now() },
    });
    if (locked.count !== 1) return notFound();
    return tx.ipdRoomCategory.findFirstOrThrow({ where: { id, tenantId: actor.tenantId } });
  }

  async updateCategory(actor: IpdActor, id: string, body: unknown) {
    const input = parseCategoryUpdate(body);
    return this.write(async (tx) => {
      await this.lockCategory(tx, actor, id);
      await tx.ipdRoomCategory.update({ where: { id }, data: input });
      await this.audit(tx, actor, IPD_AUDIT.categoryUpdate, 'ipd_room_category', id, {
        changed: Object.keys(input),
      });
      return { id };
    });
  }

  async removeCategory(actor: IpdActor, id: string) {
    return this.write(async (tx) => {
      await this.lockCategory(tx, actor, id);
      if (await this.occupancy.hasHadPatient(tx, actor.tenantId, { categoryId: id })) {
        return conflict('HAS_HAD_PATIENT');
      }
      const wards = await tx.ipdWard.count({
        where: { tenantId: actor.tenantId, categoryId: id, removedAt: null },
      });
      if (wards > 0) return conflict('CATEGORY_HAS_WARDS');
      await tx.ipdRoomCategory.update({
        where: { id },
        data: { removedAt: this.clock.now(), isActive: false },
      });
      await this.audit(tx, actor, IPD_AUDIT.categoryUpdate, 'ipd_room_category', id, {
        changed: ['removed'],
      });
      return { id };
    });
  }

  /** A rate change is a new row from today or later: what past days cost never changes. */
  async addRate(actor: IpdActor, id: string, body: unknown) {
    const input = parseRate(body);
    return this.write(async (tx) => {
      await this.lockCategory(tx, actor, id);
      if (input.effectiveFrom < (await this.today(tx, actor.tenantId))) {
        return invalid('effectiveFrom', 'DATE_IN_PAST');
      }
      const row = await tx.ipdRoomRate.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          categoryId: id,
          ratePaise: input.ratePaise,
          effectiveFrom: asDate(input.effectiveFrom),
          createdBy: actor.userId,
        },
      });
      await this.audit(tx, actor, IPD_AUDIT.rateCreate, 'ipd_room_rate', row.id);
      return { id: row.id };
    });
  }

  // ---------------------------------------------------------------- wards or rooms

  /** A ward can only be put in a category of this branch that is in use. */
  private async usableCategory(tx: TenantTx, actor: IpdActor, id: string): Promise<void> {
    const category = await this.lockCategory(tx, actor, id);
    if (!category.isActive) return conflict('CATEGORY_INACTIVE');
  }

  private async newWard(
    tx: TenantTx,
    actor: IpdActor,
    ward: { name: string; categoryId: string; gender: 'ANYONE' | 'MALE_ONLY' | 'FEMALE_ONLY' },
    beds: number,
  ): Promise<string> {
    const scope = { tenantId: actor.tenantId, branchId: actor.branchId };
    const row = await tx.ipdWard.create({ data: { ...scope, ...ward } });
    await tx.ipdBed.createMany({
      data: Array.from({ length: beds }, (_, i) => ({ ...scope, wardId: row.id, bedNo: i + 1 })),
    });
    return row.id;
  }

  async createWard(actor: IpdActor, body: unknown) {
    const { beds, ...ward } = parseWardCreate(body);
    return this.write(async (tx) => {
      await this.usableCategory(tx, actor, ward.categoryId);
      const id = await this.newWard(tx, actor, ward, beds);
      await this.audit(tx, actor, IPD_AUDIT.wardCreate, 'ipd_ward', id, { beds });
      return { id };
    });
  }

  /** Many rooms at once (prefix P, 1 to 15 gives P1 to P15). All of them or none. */
  async createWards(actor: IpdActor, body: unknown) {
    const input = parseWardBulk(body);
    return this.write(async (tx) => {
      await this.usableCategory(tx, actor, input.categoryId);
      const ids: string[] = [];
      for (let n = input.from; n <= input.to; n += 1) {
        const name = `${input.prefix}${n}`;
        if (name.length > IPD_LIMITS.nameMax) return invalid('prefix', 'TOO_LONG');
        ids.push(
          await this.newWard(
            tx,
            actor,
            { name, categoryId: input.categoryId, gender: input.gender },
            input.beds,
          ),
        );
      }
      await this.audit(tx, actor, IPD_AUDIT.wardBulkCreate, 'ipd_ward', ids[0]!, {
        wards: ids.length,
        beds: ids.length * input.beds,
      });
      return { created: ids.length };
    });
  }

  private async lockWard(tx: TenantTx, actor: IpdActor, id: string) {
    const locked = await tx.ipdWard.updateMany({
      where: { id, tenantId: actor.tenantId, branchId: actor.branchId, removedAt: null },
      data: { updatedAt: this.clock.now() },
    });
    if (locked.count !== 1) return notFound();
    return tx.ipdWard.findFirstOrThrow({ where: { id, tenantId: actor.tenantId } });
  }

  private async mustBeFree(tx: TenantTx, actor: IpdActor, scope: BedScope): Promise<void> {
    const inside = await this.occupancy.currentGenders(tx, actor.tenantId, scope);
    if (inside.length > 0) return conflict('BED_OCCUPIED');
  }

  async updateWard(actor: IpdActor, id: string, body: unknown) {
    const input = parseWardUpdate(body);
    return this.write(async (tx) => {
      const ward = await this.lockWard(tx, actor, id);
      if (input.categoryId && input.categoryId !== ward.categoryId) {
        await this.usableCategory(tx, actor, input.categoryId);
      }
      if (input.isActive === false) {
        await this.mustBeFree(tx, actor, { wardId: id });
      }
      if (input.gender && input.gender !== 'ANYONE' && input.gender !== ward.gender) {
        const allowed = input.gender === 'MALE_ONLY' ? 'M' : 'F';
        const inside = await this.occupancy.currentGenders(tx, actor.tenantId, { wardId: id });
        if (inside.some((g) => g !== allowed)) return conflict('GENDER_IN_USE');
      }
      await tx.ipdWard.update({ where: { id }, data: input });
      await this.audit(tx, actor, IPD_AUDIT.wardUpdate, 'ipd_ward', id, {
        changed: Object.keys(input),
      });
      return { id };
    });
  }

  async removeWard(actor: IpdActor, id: string) {
    return this.write(async (tx) => {
      await this.lockWard(tx, actor, id);
      if (await this.occupancy.hasHadPatient(tx, actor.tenantId, { wardId: id })) {
        return conflict('HAS_HAD_PATIENT');
      }
      const gone = { removedAt: this.clock.now(), isActive: false };
      await tx.ipdBed.updateMany({
        where: { tenantId: actor.tenantId, wardId: id, removedAt: null },
        data: gone,
      });
      await tx.ipdWard.update({ where: { id }, data: gone });
      await this.audit(tx, actor, IPD_AUDIT.wardUpdate, 'ipd_ward', id, { changed: ['removed'] });
      return { id };
    });
  }

  // ---------------------------------------------------------------- beds

  async addBeds(actor: IpdActor, wardId: string, body: unknown) {
    const { count } = parseBedAdd(body);
    return this.write(async (tx) => {
      await this.lockWard(tx, actor, wardId);
      const beds = await tx.ipdBed.findMany({
        where: { tenantId: actor.tenantId, wardId, removedAt: null },
        select: { bedNo: true },
      });
      if (beds.length + count > IPD_LIMITS.bedsPerWardMax) return invalid('count', 'TOO_MANY');
      const last = Math.max(0, ...beds.map((b) => b.bedNo));
      await tx.ipdBed.createMany({
        data: Array.from({ length: count }, (_, i) => ({
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          wardId,
          bedNo: last + i + 1,
        })),
      });
      await this.audit(tx, actor, IPD_AUDIT.bedCreate, 'ipd_ward', wardId, { beds: count });
      return { id: wardId };
    });
  }

  /** The bed row, after locking its ward and then itself (the same order an allotment takes). */
  private async lockBed(tx: TenantTx, actor: IpdActor, id: string) {
    const bed = await tx.ipdBed.findFirst({
      where: { id, tenantId: actor.tenantId, branchId: actor.branchId, removedAt: null },
    });
    if (!bed) return notFound();
    await this.lockWard(tx, actor, bed.wardId);
    const locked = await tx.ipdBed.updateMany({
      where: { id, tenantId: actor.tenantId, removedAt: null },
      data: { updatedAt: this.clock.now() },
    });
    return locked.count === 1 ? bed : notFound();
  }

  async updateBed(actor: IpdActor, id: string, body: unknown) {
    const input = parseBedUpdate(body);
    return this.write(async (tx) => {
      await this.lockBed(tx, actor, id);
      if (!input.isActive) await this.mustBeFree(tx, actor, { bedId: id });
      await tx.ipdBed.update({ where: { id }, data: input });
      await this.audit(tx, actor, IPD_AUDIT.bedUpdate, 'ipd_bed', id, { changed: ['active'] });
      return { id };
    });
  }

  async removeBed(actor: IpdActor, id: string) {
    return this.write(async (tx) => {
      const bed = await this.lockBed(tx, actor, id);
      if (await this.occupancy.hasHadPatient(tx, actor.tenantId, { bedId: id })) {
        return conflict('HAS_HAD_PATIENT');
      }
      const beds = await tx.ipdBed.count({
        where: { tenantId: actor.tenantId, wardId: bed.wardId, removedAt: null },
      });
      // a ward without a bed is nothing: remove the ward instead
      if (beds === 1) return conflict('LAST_BED');
      await tx.ipdBed.update({
        where: { id },
        data: { removedAt: this.clock.now(), isActive: false },
      });
      await this.audit(tx, actor, IPD_AUDIT.bedUpdate, 'ipd_bed', id, { changed: ['removed'] });
      return { id };
    });
  }

  // ---------------------------------------------------------------- amounts

  /**
   * The nursing and duty doctor fees are dated, like room rates: a change applies from today, so a day posted
   * late still takes the fee of that day.
   */
  private async keepFeeRate(
    tx: TenantTx,
    actor: IpdActor,
    input: { nursingChargePaise: number; dutyDoctorChargePaise: number },
  ): Promise<void> {
    const where = { tenantId: actor.tenantId, branchId: actor.branchId };
    const latest = await tx.ipdDailyFeeRate.findFirst({
      where,
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    });
    if (
      latest?.nursingPaise === input.nursingChargePaise &&
      latest.dutyDoctorPaise === input.dutyDoctorChargePaise
    ) {
      return;
    }
    await tx.ipdDailyFeeRate.create({
      data: {
        ...where,
        nursingPaise: input.nursingChargePaise,
        dutyDoctorPaise: input.dutyDoctorChargePaise,
        effectiveFrom: asDate(await this.today(tx, actor.tenantId)),
        createdBy: actor.userId,
      },
    });
  }

  /** A doctor's IPD visit fee from a date (today or later); the earlier ones stay as they were. */
  async saveVisitFee(actor: IpdActor, doctorId: string, body: unknown) {
    const input = parseVisitFee(body);
    return this.write(async (tx) => {
      const doctor = await findDoctor(tx, actor, doctorId);
      if (!doctor) return notFound();
      if (input.effectiveFrom < (await this.today(tx, actor.tenantId))) {
        return invalid('effectiveFrom', 'DATE_IN_PAST');
      }
      await tx.ipdDoctorVisitFee.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          ...doctor,
          feePaise: input.feePaise,
          effectiveFrom: asDate(input.effectiveFrom),
          createdBy: actor.userId,
        },
      });
      const entity = doctor.visitingDoctorId ? 'ipd_visiting_doctor' : 'doctor_profile';
      await this.audit(tx, actor, IPD_AUDIT.visitFee, entity, doctorId);
      return { id: doctorId };
    });
  }

  async saveSettings(actor: IpdActor, body: unknown) {
    const input = parseSettings(body);
    const where = { tenantId: actor.tenantId, branchId: actor.branchId };
    return this.write(async (tx) => {
      const row = await tx.ipdSettings.upsert({
        where: { tenantId_branchId: where },
        create: { ...where, ...input },
        update: input,
      });
      await this.keepFeeRate(tx, actor, input);
      await this.audit(tx, actor, IPD_AUDIT.settingsUpdate, 'ipd_settings', row.id);
      return input;
    });
  }
  /**
   * The refund alone limit of the branch: null is no limit, 0 is never alone. A Super Admin sets it, and it has
   * a route of its own, so a blank box of the amounts form can never remove it. The line holds no amount.
   */
  /** The number is the hospital's, so only who holds the set-up right in EVERY branch changes it. */
  async saveBackDays(actor: IpdActor, body: unknown) {
    const days = whole(fields(body, ['days']), 'days', BACKDATE_DAYS.min, BACKDATE_DAYS.max);
    if (!(await this.earlier.canEditDays())) throw ipdError(403, 'BRANCH_SCOPE_FORBIDDEN');
    const now = this.clock.now();
    const save = () =>
      this.tenantDb.withTenant(async (tx) => {
        const id = await writeHospitalNumber(tx, actor.tenantId, BACKDATE_DAYS, days, now);
        await this.audit(tx, actor, IPD_AUDIT.backDaysUpdate, 'hospital_setting', id, { days });
        return { days };
      });
    try {
      return await save();
    } catch (error) {
      // the other save of the same instant made the row between our look and our write
      if (isUniqueViolation(error)) return save();
      throw error;
    }
  }

  async saveRefundLimit(actor: IpdActor, body: unknown) {
    const { limitPaise } = parseRefundLimit(body);
    const where = { tenantId: actor.tenantId, branchId: actor.branchId };
    return this.write(async (tx) => {
      if (!(await isSuperAdmin(tx, actor))) throw new ForbiddenException();
      const data = { adminRefundAloneLimitPaise: limitPaise };
      const row = await tx.ipdSettings.upsert({
        where: { tenantId_branchId: where },
        create: { ...where, ...data },
        update: data,
      });
      await this.audit(tx, actor, IPD_AUDIT.refundLimitUpdate, 'ipd_settings', row.id);
      return { limitPaise };
    });
  }
}
