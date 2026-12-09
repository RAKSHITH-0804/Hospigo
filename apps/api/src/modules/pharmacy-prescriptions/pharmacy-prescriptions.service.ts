import { prescribedUnits, totalDoseText } from './pharmacy-prescribed-units';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { ageParts } from '../../common/age';
import { Prisma } from '../../generated/prisma';
import { localDate, startOfLocalDay } from '../opd-prices/local-date';
import { conflict, invalid, notFound } from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { hospitalToday, hospitalZone } from '../pharmacy-stock/engine/stock-time';
import {
  PHARMACY_RX_AUDIT as AUDIT,
  PHARMACY_RX_CONFIG as C,
  PHARMACY_RX_DEFAULT_VALID_DAYS,
  type RxFilter,
  type RxStoredState,
} from './pharmacy-prescriptions.config';
import {
  addDays,
  expiresInDays,
  isMarkable,
  isStoredState,
  lineStatus,
  maskPhone,
  parseSearch,
  RX_TERMINAL_STATES,
  prescriptionStatus,
} from './pharmacy-prescriptions.rules';
import { isoDate } from '../pharmacy-stock/engine/stock-time';

const clampPage = (n: number | undefined): number =>
  Math.max(Math.trunc(Number.isFinite(n) ? Number(n) : 1), 1);
const clampSize = (n: number | undefined): number =>
  Math.min(
    Math.max(Math.trunc(Number.isFinite(n) ? Number(n) : C.listDefaultPageSize), 1),
    C.listMaxPageSize,
  );

type DayCtx = { zone: string; today: string; validDays: number; tokenPrefix: string };

/**
 * The prescription inbox of the pharmacy (P2a(a)). It READS the OPD prescription (completed consultations and their
 * lines) through the database layer and never writes an OPD table; its own records are the line marks and the
 * view log. Hospital, branch and user come from the verified token only; everything is limited to the branch.
 * The list shows a masked phone number; opening a prescription is written to the view log (DPDP).
 */
/**
 * "Open or partly dispensed": at least one line has no final mark (Given, Not taken, Bought outside). Written as NOT EXISTS
 * (about three times faster to count). The list and the open count both use it, so the numbers always agree.
 */
function openCondition(): Prisma.Sql {
  return Prisma.sql`AND EXISTS (
          SELECT 1 FROM prescription_items i
           WHERE i.tenant_id = c.tenant_id AND i.consultation_id = c.id
             AND NOT EXISTS (
               SELECT 1 FROM pharmacy_rx_line_states s
                WHERE s.tenant_id = i.tenant_id AND s.prescription_item_id = i.id
                  AND s.state IN (${Prisma.join([...RX_TERMINAL_STATES])})))`;
}

@Injectable()
export class PharmacyPrescriptionsService {
  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async dayCtx(tx: TenantTx, tenantId: string): Promise<DayCtx> {
    const zone = await hospitalZone(tx, tenantId);
    const [settings, opd] = await Promise.all([
      tx.pharmacySettings.findUnique({
        where: { tenantId },
        select: { prescriptionValidDays: true },
      }),
      tx.opdSettings.findUnique({ where: { tenantId }, select: { tokenPrefix: true } }),
    ]);
    return {
      zone,
      today: hospitalToday(this.clock.now(), zone),
      validDays: settings?.prescriptionValidDays ?? PHARMACY_RX_DEFAULT_VALID_DAYS,
      tokenPrefix: opd?.tokenPrefix ?? 'T',
    };
  }

  /** Days left, expired or not, for a prescription completed at a moment. */
  private daysLeft(day: DayCtx, completedAt: Date): { expiresInDays: number; expired: boolean } {
    const left = expiresInDays(localDate(completedAt, day.zone), day.validDays, day.today);
    return { expiresInDays: left, expired: left < 0 };
  }

  // ------------------------------------------------------------------------------------------ list

  /** How many prescriptions of this branch are open (inside the validity days). One indexed count, nothing else. */
  async openCount(actor: PharmacyActor): Promise<{ count: number }> {
    return this.tenantDb.withTenant(async (tx) => {
      const day = await this.dayCtx(tx, actor.tenantId);
      const from = startOfLocalDay(addDays(day.today, -day.validDays), day.zone);
      const [row] = await tx.$queryRaw<Array<{ total: number }>>`SELECT count(*)::int AS total
          FROM consultations c
         WHERE c.tenant_id = ${actor.tenantId} AND c.branch_id = ${actor.branchId}
           AND c.status = 'COMPLETED' AND c.completed_at >= ${from}
           AND EXISTS (SELECT 1 FROM prescription_items pi
                        WHERE pi.tenant_id = c.tenant_id AND pi.consultation_id = c.id)
           ${openCondition()}`;
      return { count: row?.total ?? 0 };
    });
  }

  async list(
    actor: PharmacyActor,
    query: { q?: string; filter?: string; page?: number; pageSize?: number },
    /** The dashboard asks for the ones that expire first (oldest completed first); the endpoint never sets it. */
    options: { oldestFirst?: boolean } = {},
  ) {
    const filter = (query.filter ?? 'open') as RxFilter;
    if (!C.filters.includes(filter)) return invalid('filter', 'FILTER_INVALID');
    const search = parseSearch(query.q);
    const page = clampPage(query.page);
    const pageSize = clampSize(query.pageSize);
    return this.tenantDb.withTenant(async (tx) => {
      const day = await this.dayCtx(tx, actor.tenantId);
      const back = day.validDays + (filter === 'all' ? C.expiredLookbackDays : 0);
      const from = startOfLocalDay(addDays(day.today, -back), day.zone);

      if (search?.matchesNothing) {
        return { today: day.today, validDays: day.validDays, page, pageSize, total: 0, items: [] };
      }
      // Every filter runs in the database BEFORE paging, so the total is real and nothing is cut off silently.
      // The search uses strpos (no wildcards), so a typed % or _ means itself.
      const conds: Prisma.Sql[] = [];
      if (search) {
        const parts = [
          Prisma.sql`strpos(lower(p.name), lower(${search.q})) > 0`,
          Prisma.sql`strpos(lower(p.uhid), lower(${search.q})) > 0`,
        ];
        if (search.phoneDigits) parts.push(Prisma.sql`strpos(p.phone, ${search.phoneDigits}) > 0`);
        if (search.tokenNo !== null) {
          parts.push(
            Prisma.sql`(v.token_no = ${search.tokenNo} AND v.token_date = ${day.today}::date)`,
          );
        }
        conds.push(Prisma.sql`AND (${Prisma.join(parts, ' OR ')})`);
      }
      if (filter === 'open') {
        // open or partly dispensed: at least one line is not yet Given, Not taken or Bought outside
        // written as NOT EXISTS (a line with no terminal mark): the same answer as before, about three times faster to count
        conds.push(openCondition());
      }
      const where = Prisma.sql`FROM consultations c
          JOIN opd_visits v ON v.tenant_id = c.tenant_id AND v.id = c.visit_id
          JOIN patients p ON p.tenant_id = v.tenant_id AND p.id = v.patient_id
         WHERE c.tenant_id = ${actor.tenantId} AND c.branch_id = ${actor.branchId}
           AND c.status = 'COMPLETED' AND c.completed_at >= ${from}
           AND EXISTS (SELECT 1 FROM prescription_items pi
                        WHERE pi.tenant_id = c.tenant_id AND pi.consultation_id = c.id)
           ${conds.length > 0 ? Prisma.join(conds, ' ') : Prisma.empty}`;
      const [counted] = await tx.$queryRaw<
        Array<{ total: number }>
      >`SELECT count(*)::int AS total ${where}`;
      const total = counted?.total ?? 0;
      const pageIds = (
        await tx.$queryRaw<Array<{ id: string }>>`SELECT c.id ${where}
          ORDER BY ${options.oldestFirst ? Prisma.sql`c.completed_at ASC, c.id ASC` : Prisma.sql`c.completed_at DESC, c.id DESC`}
          LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`
      ).map((r) => r.id);
      const found = await tx.consultation.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          id: { in: pageIds },
        },
        select: {
          id: true,
          completedAt: true,
          doctor: { select: { printedName: true, user: { select: { displayName: true } } } },
          visit: {
            select: {
              id: true,
              tokenNo: true,
              tokenDate: true,
              patient: { select: { id: true, name: true, uhid: true, phone: true } },
            },
          },
          prescriptionItems: { select: { id: true } },
        },
      });
      const byId = new Map(found.map((r) => [r.id, r]));
      const rows = pageIds.map((id) => byId.get(id)).filter((r) => r !== undefined);
      const itemIds = rows.flatMap((r) => r.prescriptionItems.map((i) => i.id));
      const marks = await tx.pharmacyRxLineState.findMany({
        where: { tenantId: actor.tenantId, prescriptionItemId: { in: itemIds } },
        select: { prescriptionItemId: true, state: true },
      });
      const stateOf = new Map(
        marks
          .filter((m) => isStoredState(m.state))
          .map((m) => [m.prescriptionItemId, m.state as RxStoredState]),
      );

      const all = rows
        .filter((r) => r.prescriptionItems.length > 0 && r.completedAt)
        .map((r) => {
          const left = this.daysLeft(day, r.completedAt!);
          const stored = r.prescriptionItems.map((i) => stateOf.get(i.id));
          const status = prescriptionStatus(stored, left.expired);
          const pending = stored.filter((s) => (s ?? 'PENDING') === 'PENDING').length;
          const token =
            r.visit.tokenNo !== null && r.visit.tokenDate
              ? `${day.tokenPrefix}${r.visit.tokenNo}`
              : null;
          return {
            consultationId: r.id,
            visitId: r.visit.id,
            status,
            expiresInDays: left.expiresInDays,
            completedAt: r.completedAt,
            lineCount: r.prescriptionItems.length,
            pendingCount: pending,
            token,
            tokenIsToday: r.visit.tokenDate !== null && isoDate(r.visit.tokenDate) === day.today,
            patient: {
              id: r.visit.patient.id,
              name: r.visit.patient.name,
              uhid: r.visit.patient.uhid,
              phoneMasked: maskPhone(r.visit.patient.phone),
            },
            doctorName: r.doctor.printedName?.trim() || r.doctor.user.displayName,
          };
        });

      return {
        today: day.today,
        validDays: day.validDays,
        page,
        pageSize,
        total,
        items: all,
      };
    });
  }

  // ------------------------------------------------------------------------------------------ open one

  private async loadOne(tx: TenantTx, actor: PharmacyActor, consultationId: string) {
    const c = await tx.consultation.findFirst({
      where: {
        id: consultationId,
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        status: 'COMPLETED',
      },
      select: {
        id: true,
        completedAt: true,
        advice: true,
        doctorDetails: true,
        _count: { select: { versions: true } },
        doctor: {
          select: {
            printedName: true,
            department: true,
            qualifications: true,
            speciality: true,
            registrationNo: true,
            user: { select: { displayName: true } },
          },
        },
        visit: {
          select: {
            id: true,
            visitDate: true,
            tokenNo: true,
            tokenDate: true,
            patient: {
              select: {
                id: true,
                name: true,
                uhid: true,
                phone: true,
                gender: true,
                dateOfBirth: true,
                dobIsEstimated: true,
              },
            },
          },
        },
        prescriptionItems: {
          orderBy: { lineNo: 'asc' },
          select: {
            id: true,
            lineNo: true,
            medicineId: true,
            medicineName: true,
            isUnlisted: true,
            dose: true,
            frequency: true,
            duration: true,
            instructions: true,
            medicine: { select: { strength: true, unit: true, unitsPerPack: true } },
          },
        },
      },
    });
    if (!c || !c.completedAt) return notFound();
    return c as typeof c & { completedAt: Date };
  }

  private async detailOf(tx: TenantTx, actor: PharmacyActor, consultationId: string) {
    const day = await this.dayCtx(tx, actor.tenantId);
    const c = await this.loadOne(tx, actor, consultationId);
    const marks = await tx.pharmacyRxLineState.findMany({
      where: {
        tenantId: actor.tenantId,
        prescriptionItemId: { in: c.prescriptionItems.map((i) => i.id) },
      },
      select: { prescriptionItemId: true, state: true },
    });
    const stateOf = new Map(
      marks
        .filter((m) => isStoredState(m.state))
        .map((m) => [m.prescriptionItemId, m.state as RxStoredState]),
    );
    const left = this.daysLeft(day, c.completedAt);
    const stored = c.prescriptionItems.map((i) => stateOf.get(i.id));
    return {
      day,
      c,
      body: {
        consultationId: c.id,
        visitId: c.visit.id,
        status: prescriptionStatus(stored, left.expired),
        expiresInDays: left.expiresInDays,
        validDays: day.validDays,
        completedAt: c.completedAt,
        token:
          c.visit.tokenNo !== null && c.visit.tokenDate
            ? `${day.tokenPrefix}${c.visit.tokenNo}`
            : null,
        doctorName: c.doctor.printedName?.trim() || c.doctor.user.displayName,
        advice: c.advice,
        patient: {
          id: c.visit.patient.id,
          name: c.visit.patient.name,
          uhid: c.visit.patient.uhid,
          gender: c.visit.patient.gender,
          phone: c.visit.patient.phone,
        },
        lines: c.prescriptionItems.map((i) => ({
          id: i.id,
          lineNo: i.lineNo,
          /** the catalogue medicine (null for an unlisted one): what the counter bills */
          medicineId: i.medicineId,
          medicineName: i.medicineName,
          isUnlisted: i.isUnlisted,
          dose: i.dose,
          frequency: i.frequency,
          duration: i.duration,
          instructions: i.instructions,
          /** single units asked for (dose x times a day x days) when it can be read; null otherwise */
          prescribedUnits: prescribedUnits(i, i.medicine ?? undefined),
          /** the whole dose over the course in the dose's own words ("15 tablets", "75 ml") */
          totalDose: totalDoseText(i, i.medicine ?? undefined),
          state: stateOf.get(i.id) ?? 'PENDING',
          status: lineStatus(stateOf.get(i.id), left.expired),
        })),
      },
    };
  }

  /** Opens one prescription of this branch. Each open is written to the view log (who, which, when). */
  async open(actor: PharmacyActor, consultationId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const { c, body } = await this.detailOf(tx, actor, consultationId);
      await this.logView(tx, actor, c.id, c.visit.patient.id, 'OPEN');
      return body;
    });
  }

  /** One row in the view log (used by open and, in the printing step, by print). */
  async logView(
    tx: TenantTx,
    actor: PharmacyActor,
    consultationId: string,
    patientId: string,
    action: 'OPEN' | 'PRINT',
  ): Promise<void> {
    await tx.pharmacyRxViewLog.create({
      data: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        viewerUserId: actor.userId,
        consultationId,
        patientId,
        action,
      },
    });
  }

  // ------------------------------------------------------------------------------------------ print

  /**
   * What the prescription copy needs (header, patient, doctor as completed, the medicines with the pharmacy marks).
   * The doctor's details are the copy taken when the note was completed. Writes one PRINT row to the view log.
   */
  async printData(actor: PharmacyActor, consultationId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const { c, body, day } = await this.detailOf(tx, actor, consultationId);
      const copy =
        c.doctorDetails && typeof c.doctorDetails === 'object' && !Array.isArray(c.doctorDetails)
          ? (c.doctorDetails as Record<string, unknown>)
          : null;
      const text = (v: unknown): string | null =>
        typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
      const name = text(copy?.name) ?? c.doctor.user.displayName;
      const printedName = text(copy?.printedName) ?? (copy ? null : text(c.doctor.printedName));
      const dob = c.visit.patient.dateOfBirth;
      const today = new Date(`${day.today}T00:00:00.000Z`);
      const age = dob
        ? ageParts(
            { year: dob.getUTCFullYear(), month: dob.getUTCMonth() + 1, day: dob.getUTCDate() },
            {
              year: today.getUTCFullYear(),
              month: today.getUTCMonth() + 1,
              day: today.getUTCDate(),
            },
          )
        : null;
      await this.logView(tx, actor, c.id, c.visit.patient.id, 'PRINT');
      return {
        consultationId: c.id,
        status: body.status,
        amended: c._count.versions > 0,
        visitDate: isoDate(c.visit.visitDate),
        token: body.token,
        patient: {
          name: body.patient.name,
          uhid: body.patient.uhid,
          gender: body.patient.gender,
          ageYears: age ? age.years : null,
          age,
          dobIsEstimated: c.visit.patient.dobIsEstimated,
        },
        doctor: {
          printName: printedName ?? name,
          department: text(copy?.department) ?? (copy ? null : text(c.doctor.department)),
          qualifications:
            text(copy?.qualifications) ?? (copy ? null : text(c.doctor.qualifications)),
          speciality: text(copy?.speciality) ?? (copy ? null : text(c.doctor.speciality)),
          registrationNo:
            text(copy?.registrationNo) ?? (copy ? null : text(c.doctor.registrationNo)),
          signatureImageId: text(copy?.signatureImageId),
        },
        lines: body.lines.map((l) => ({
          lineNo: l.lineNo,
          medicineName: l.medicineName,
          dose: l.dose,
          frequency: l.frequency,
          duration: l.duration,
          instructions: l.instructions,
          state: l.state,
        })),
      };
    });
  }

  // ------------------------------------------------------------------------------------------ mark a line

  async markLine(actor: PharmacyActor, itemId: string, state: unknown) {
    if (!isMarkable(state)) return invalid('state', 'STATE_INVALID');
    await this.tenantDb.withTenant(async (tx) => {
      const item = await tx.prescriptionItem.findFirst({
        where: { id: itemId, tenantId: actor.tenantId, branchId: actor.branchId },
        select: {
          id: true,
          consultation: { select: { id: true, status: true, completedAt: true } },
        },
      });
      if (!item || item.consultation.status !== 'COMPLETED' || !item.consultation.completedAt) {
        return notFound();
      }
      const day = await this.dayCtx(tx, actor.tenantId);
      if (this.daysLeft(day, item.consultation.completedAt).expired) {
        return conflict('PRESCRIPTION_EXPIRED');
      }
      const key = {
        tenantId_prescriptionItemId: { tenantId: actor.tenantId, prescriptionItemId: item.id },
      };
      const current = await tx.pharmacyRxLineState.findUnique({
        where: key,
        select: { state: true },
      });
      if (current && (current.state === 'GIVEN' || current.state === 'PARTLY_GIVEN')) {
        return conflict('LINE_ALREADY_GIVEN');
      }
      if (!current && state === 'PENDING') return; // nothing to clear
      await tx.pharmacyRxLineState.upsert({
        where: key,
        create: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          prescriptionItemId: item.id,
          state,
          markedBy: actor.userId,
        },
        update: { state, markedBy: actor.userId, markedAt: this.clock.now() },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: AUDIT.mark.action,
          entityType: AUDIT.mark.entityType,
          entityId: item.id,
          reason: 'Prescription line marked',
          metadata: { kind: 'MARK', state },
        },
      });
    });
    return this.lineView(actor, itemId);
  }

  private async lineView(actor: PharmacyActor, itemId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const item = await tx.prescriptionItem.findFirst({
        where: { id: itemId, tenantId: actor.tenantId, branchId: actor.branchId },
        select: { id: true, consultation: { select: { completedAt: true } } },
      });
      if (!item || !item.consultation.completedAt) return notFound();
      const day = await this.dayCtx(tx, actor.tenantId);
      const mark = await tx.pharmacyRxLineState.findUnique({
        where: {
          tenantId_prescriptionItemId: { tenantId: actor.tenantId, prescriptionItemId: item.id },
        },
        select: { state: true },
      });
      const stored = mark && isStoredState(mark.state) ? mark.state : undefined;
      return {
        id: item.id,
        state: stored ?? 'PENDING',
        status: lineStatus(stored, this.daysLeft(day, item.consultation.completedAt).expired),
      };
    });
  }

  // ------------------------------------------------------------------------------------------ view log

  async viewLog(actor: PharmacyActor, query: { page?: number }) {
    const page = clampPage(query.page);
    const take = C.viewLogPageSize;
    return this.tenantDb.withTenant(async (tx) => {
      const where = { tenantId: actor.tenantId, branchId: actor.branchId };
      const [total, rows] = await Promise.all([
        tx.pharmacyRxViewLog.count({ where }),
        tx.pharmacyRxViewLog.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * take,
          take,
        }),
      ]);
      const users = await tx.user.findMany({
        where: {
          tenantId: actor.tenantId,
          id: { in: [...new Set(rows.map((r) => r.viewerUserId))] },
        },
        select: { id: true, displayName: true },
      });
      const patients = await tx.patient.findMany({
        where: { tenantId: actor.tenantId, id: { in: [...new Set(rows.map((r) => r.patientId))] } },
        select: { id: true, name: true, uhid: true },
      });
      const userName = new Map(users.map((u) => [u.id, u.displayName]));
      const patient = new Map(patients.map((p) => [p.id, p]));
      return {
        page,
        pageSize: take,
        total,
        items: rows.map((r) => ({
          id: r.id,
          action: r.action as 'OPEN' | 'PRINT',
          createdAt: r.createdAt,
          consultationId: r.consultationId,
          viewer: { id: r.viewerUserId, name: userName.get(r.viewerUserId) ?? null },
          patient: {
            id: r.patientId,
            name: patient.get(r.patientId)?.name ?? null,
            uhid: patient.get(r.patientId)?.uhid ?? null,
          },
        })),
      };
    });
  }
}
