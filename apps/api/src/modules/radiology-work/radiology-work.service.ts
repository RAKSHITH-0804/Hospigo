import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import type { Prisma } from '../../generated/prisma';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { conflict, notFound, parsed } from '../radiology-core/radiology-errors';
import {
  RADIOLOGY_AUDIT,
  RADIOLOGY_CONFIG as C,
  type StudyStatus,
} from '../radiology-core/radiology.config';
import { deliveryOf } from './radiology-status.service';
import { isLow } from '../radiology-catalogue/radiology-consumables.service';
import {
  parseComplete,
  parseConsent,
  parseDateSort,
  parseStart,
  parseStatusFilter,
} from './radiology-work.rules';

type StudyRow = Prisma.RadiologyStudyGetPayload<{
  include: {
    visit: {
      select: {
        patient: { select: { id: true; uhid: true; name: true; gender: true } };
        doctor: { select: { user: { select: { displayName: true } } } };
        ipdOrders: { select: typeof INPATIENT_SELECT };
      };
    };
    technician: { select: { displayName: true } };
    consents: { select: { id: true } };
    reports: { select: { id: true; version: true; format: true } };
  };
}>;

export type StudyView = {
  id: string;
  code: string;
  name: string;
  modality: string | null;
  status: StudyStatus;
  contrastPossible: boolean;
  contrastUsed: boolean | null;
  /** Raised at the reception as an emergency. */
  emergency: boolean;
  createdAt: string;
  startedAt: string | null;
  doneAt: string | null;
  reportedAt: string | null;
  patient: { id: string; uhid: string; name: string; gender: string | null };
  /** Null for a walk-in (a reception scan order without a doctor). */
  doctorName: string | null;
  technicianName: string | null;
  consentRecorded: boolean;
  /** The current report (the file is opened through the report routes), or null. */
  report: { id: string; version: number; format: string } | null;
  /** Only for an inpatient order: the admission and the bed now (null while waiting for a bed). */
  inpatient?: {
    ipNumber: string;
    bed: { wardName: string; bedNo: number; bedsInWard: number } | null;
  };
};

function inpatientOf(r: StudyRow): Pick<StudyView, 'inpatient'> {
  const admission = r.visit.ipdOrders?.[0]?.admission;
  if (!admission) return {};
  const bed = admission.assignments[0]?.bed;
  return {
    inpatient: {
      ipNumber: admission.ipNumber,
      bed: bed
        ? { wardName: bed.ward.name, bedNo: bed.bedNo, bedsInWard: bed.ward.beds.length }
        : null,
    },
  };
}

/** The admission of an inpatient order's scan, with the bed the patient is in now (read live). */
const INPATIENT_SELECT = {
  admission: {
    select: {
      ipNumber: true,
      assignments: {
        where: { toAt: null },
        select: {
          bed: {
            select: {
              bedNo: true,
              ward: {
                select: { name: true, beds: { where: { removedAt: null }, select: { id: true } } },
              },
            },
          },
        },
      },
    },
  },
} as const;

const STUDY_INCLUDE = {
  visit: {
    select: {
      patient: { select: { id: true, uhid: true, name: true, gender: true } },
      doctor: { select: { user: { select: { displayName: true } } } },
      ipdOrders: { take: 1, select: INPATIENT_SELECT },
    },
  },
  technician: { select: { displayName: true } },
  consents: { select: { id: true } },
  reports: { where: { isCurrent: true }, select: { id: true, version: true, format: true } },
} as const;

export function studyView(r: StudyRow): StudyView {
  return {
    id: r.id,
    code: r.codeSnapshot,
    name: r.nameSnapshot,
    modality: r.modality,
    status: r.status as StudyStatus,
    contrastPossible: r.contrastPossible,
    contrastUsed: r.contrastUsed,
    emergency: r.emergency,
    createdAt: r.createdAt.toISOString(),
    startedAt: r.startedAt ? r.startedAt.toISOString() : null,
    doneAt: r.doneAt ? r.doneAt.toISOString() : null,
    reportedAt: r.reportedAt ? r.reportedAt.toISOString() : null,
    patient: r.visit.patient,
    ...inpatientOf(r),
    doctorName: r.visit.doctor?.user.displayName ?? null,
    technicianName: r.technician?.displayName ?? null,
    consentRecorded: r.consents.length > 0,
    report: r.reports[0] ?? null,
  };
}

/**
 * Radiology R4: the technician's work. The list of paid scans, the contrast consent (recorded BEFORE the scan), start,
 * and done with the contrast and film used. Every step is ONE conditional update on the status, so two clicks (or two
 * technicians) at the same moment cannot both win; the database also refuses going back, contrast without consent and a
 * count below zero.
 */
@Injectable()
export class RadiologyWorkService {
  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(
    actor: RadiologyActor,
    query: { status?: string; q?: string; sort?: string; page: number; pageSize: number },
  ) {
    const statuses = parsed(() => parseStatusFilter(query.status, ['BILLED', 'IN_PROGRESS']));
    const order = parsed(() => parseDateSort(query.sort, 'asc'));
    const byDone = statuses.every((st) => st === 'DONE' || st === 'REPORTED');
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const where: Prisma.RadiologyStudyWhereInput = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      status: { in: statuses },
      ...(q
        ? {
            OR: [
              { nameSnapshot: { contains: q, mode: 'insensitive' } },
              { visit: { patient: { name: { contains: q, mode: 'insensitive' } } } },
              { visit: { patient: { uhid: { contains: q, mode: 'insensitive' } } } },
              // the desk finds a patient by the number on the paper they hold: the bill or the receipt
              { bill: { billNumber: { contains: q, mode: 'insensitive' } } },
              {
                bill: {
                  receipts: { some: { receiptNumber: { contains: q, mode: 'insensitive' } } },
                },
              },
            ],
          }
        : {}),
    };
    return this.tenantDb.withTenant(async (tx) => {
      const total = await tx.radiologyStudy.count({ where });
      const rows = await tx.radiologyStudy.findMany({
        where,
        // the Date column shows when it was billed, or (for finished scans) when it was done: sort by that
        // an emergency scan sits at the top of the open work (the Date sort orders the rest)
        orderBy: [
          ...(byDone ? [] : [{ emergency: 'desc' as const }]),
          { [byDone ? 'doneAt' : 'createdAt']: order },
          { id: order },
        ],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: STUDY_INCLUDE,
      });
      return { items: rows.map(studyView), total, page: query.page, pageSize: query.pageSize };
    });
  }

  async one(actor: RadiologyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const row = await tx.radiologyStudy.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
        include: {
          ...STUDY_INCLUDE,
          usages: {
            orderBy: [{ createdAt: 'asc' }],
            select: {
              quantity: true,
              consumable: { select: { id: true, name: true, kind: true, unit: true } },
            },
          },
        },
      });
      if (!row) {
        return notFound();
      }
      const current = await tx.radiologyReport.findFirst({
        where: { tenantId: actor.tenantId, studyId: id, isCurrent: true },
        select: {
          shares: {
            orderBy: [{ createdAt: 'desc' }],
            take: 5,
            select: { status: true, createdAt: true },
          },
        },
      });
      return {
        ...studyView(row),
        // whether the current report reached the patient (null while there is no report)
        delivery: current ? deliveryOf(current.shares) : null,
        usage: row.usages.map((u) => ({
          consumableId: u.consumable.id,
          name: u.consumable.name,
          kind: u.consumable.kind,
          unit: u.consumable.unit,
          quantity: u.quantity,
        })),
      };
    });
  }

  /** The patient's consent to contrast, before the scan. Saying it twice changes nothing (the first one stays). */
  async recordConsent(actor: RadiologyActor, id: string, body: unknown) {
    const input = parsed(() => parseConsent(body));
    return this.tenantDb.withTenant(async (tx) => {
      const study = await this.load(tx, actor, id);
      if (study.status !== 'BILLED' && study.status !== 'IN_PROGRESS') {
        return conflict('STUDY_STATE');
      }
      if (!study.contrastPossible) {
        return conflict('CONTRAST_NOT_POSSIBLE');
      }
      const existing = await tx.radiologyContrastConsent.findFirst({
        where: { tenantId: actor.tenantId, studyId: id },
        select: { id: true },
      });
      if (!existing) {
        await tx.radiologyContrastConsent.create({
          data: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            studyId: id,
            screeningNote: input.note,
            recordedBy: actor.userId,
          },
        });
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            branchId: actor.branchId,
            action: RADIOLOGY_AUDIT.consentRecord,
            entityType: 'radiology_study',
            entityId: id,
            metadata: { hasNote: input.note !== null },
          },
        });
      }
      return { studyId: id, consentRecorded: true, replayed: existing !== null };
    });
  }

  async start(actor: RadiologyActor, id: string, body: unknown) {
    const input = parsed(() => parseStart(body));
    const now = this.clock.now();
    return this.refusedByDatabase(() =>
      this.tenantDb.withTenant(async (tx) => {
        const study = await this.load(tx, actor, id);
        if (study.status !== 'BILLED') {
          return conflict('STUDY_STATE');
        }
        await this.requireNotRefunded(tx, actor, study.billId);
        await this.requireContrastRules(tx, actor, study, input.contrastUsed);
        const moved = await tx.radiologyStudy.updateMany({
          where: { id, tenantId: actor.tenantId, branchId: actor.branchId, status: 'BILLED' },
          data: {
            status: 'IN_PROGRESS',
            technicianId: actor.userId,
            startedAt: now,
            contrastUsed: input.contrastUsed,
          },
        });
        if (moved.count !== 1) {
          return conflict('STUDY_STATE');
        }
        await this.audit(tx, actor, RADIOLOGY_AUDIT.studyStart, id, {
          contrastUsed: input.contrastUsed,
        });
        return this.view(tx, actor, id);
      }),
    );
  }

  async complete(actor: RadiologyActor, id: string, body: unknown) {
    const input = parsed(() => parseComplete(body));
    const now = this.clock.now();
    return this.refusedByDatabase(() =>
      this.tenantDb.withTenant(async (tx) => {
        const study = await this.load(tx, actor, id);
        if (study.status !== 'BILLED' && study.status !== 'IN_PROGRESS') {
          return conflict('STUDY_STATE');
        }
        await this.requireNotRefunded(tx, actor, study.billId);
        // contrast is decided at the start; a scan that skipped the start decides it here
        let contrast: boolean;
        if (study.status === 'IN_PROGRESS') {
          contrast = study.contrastUsed ?? false;
          if (input.contrastUsed !== undefined && input.contrastUsed !== contrast) {
            return conflict('CONTRAST_DECIDED');
          }
        } else {
          contrast = input.contrastUsed ?? false;
        }
        await this.requireContrastRules(tx, actor, study, contrast);

        const wanted = [...input.usage].sort((a, b) => (a.consumableId < b.consumableId ? -1 : 1));
        const items =
          wanted.length === 0
            ? []
            : await tx.radiologyConsumable.findMany({
                where: {
                  tenantId: actor.tenantId,
                  branchId: actor.branchId,
                  active: true,
                  id: { in: wanted.map((w) => w.consumableId) },
                },
                select: { id: true, kind: true },
              });
        if (items.length !== wanted.length) {
          return conflict('CONSUMABLE_NOT_AVAILABLE');
        }
        const kindOf = new Map(items.map((i) => [i.id, i.kind]));
        if (!contrast && wanted.some((w) => kindOf.get(w.consumableId) === 'CONTRAST')) {
          // contrast stock is only used with a recorded consent
          return conflict('CONTRAST_NOT_CONSENTED');
        }

        const moved = await tx.radiologyStudy.updateMany({
          where: {
            id,
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            status: study.status,
          },
          data: {
            status: 'DONE',
            technicianId: study.technicianId ?? actor.userId,
            startedAt: study.startedAt ?? now,
            doneAt: now,
            contrastUsed: contrast,
          },
        });
        if (moved.count !== 1) {
          return conflict('STUDY_STATE');
        }

        const lowStock: Array<{ id: string; name: string; onHand: number; lowStockLevel: number }> =
          [];
        for (const line of wanted) {
          // ONE conditional update takes the row lock: a count never goes below zero, even with two scans at once
          const reduced = await tx.radiologyConsumable.updateMany({
            where: {
              id: line.consumableId,
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              onHand: { gte: line.quantity },
            },
            data: { onHand: { decrement: line.quantity } },
          });
          if (reduced.count !== 1) {
            return conflict('NOT_ENOUGH_STOCK');
          }
          const row = await tx.radiologyConsumable.findFirstOrThrow({
            where: { id: line.consumableId, tenantId: actor.tenantId, branchId: actor.branchId },
          });
          const move = await tx.radiologyConsumableMove.create({
            data: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              consumableId: line.consumableId,
              moveType: 'USAGE',
              delta: -line.quantity,
              balanceAfter: row.onHand,
              studyId: id,
              createdBy: actor.userId,
            },
          });
          await tx.radiologyStudyUsage.create({
            data: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              studyId: id,
              consumableId: line.consumableId,
              moveId: move.id,
              quantity: line.quantity,
              recordedBy: actor.userId,
            },
          });
          if (isLow(row)) {
            lowStock.push({
              id: row.id,
              name: row.name,
              onHand: row.onHand,
              lowStockLevel: row.lowStockLevel,
            });
          }
        }
        await this.audit(tx, actor, RADIOLOGY_AUDIT.studyComplete, id, {
          contrastUsed: contrast,
          usageLines: wanted.length,
        });
        return { study: await this.view(tx, actor, id), lowStock };
      }),
    );
  }

  // ------------------------------------------------------------------------------------ helpers

  private async load(tx: TenantTx, actor: RadiologyActor, id: string) {
    const study = await tx.radiologyStudy.findFirst({
      where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
    });
    return study ?? notFound();
  }

  /** Money given back for the bill means the scan will not be done (the database holds the same rule). */
  private async requireNotRefunded(tx: TenantTx, actor: RadiologyActor, billId: string | null) {
    // no bill at all: an inpatient order, charged to the admission (the database allows no other)
    if (billId === null) return;
    const bill = await tx.bill.findFirst({
      where: { id: billId, tenantId: actor.tenantId },
      select: { refundedPaise: true },
    });
    if (!bill || bill.refundedPaise > 0) {
      return conflict('BILL_REFUNDED');
    }
  }

  /**
   * A rule of the database refusing a step because another request got there first (a refund at the same moment, a
   * scan that moved on) is a plain 409, never a crash.
   */
  private async refusedByDatabase<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (String(error).includes('radiology:')) {
        return conflict('STUDY_STATE');
      }
      throw error;
    }
  }

  /** Contrast needs a profile that allows it and the patient's consent on record (the database checks both too). */
  private async requireContrastRules(
    tx: TenantTx,
    actor: RadiologyActor,
    study: { id: string; contrastPossible: boolean },
    contrast: boolean,
  ): Promise<void> {
    if (!contrast) {
      return;
    }
    if (!study.contrastPossible) {
      return conflict('CONTRAST_NOT_POSSIBLE');
    }
    const consent = await tx.radiologyContrastConsent.findFirst({
      where: { tenantId: actor.tenantId, studyId: study.id },
      select: { id: true },
    });
    if (!consent) {
      return conflict('CONSENT_REQUIRED');
    }
  }

  private async view(tx: TenantTx, actor: RadiologyActor, id: string): Promise<StudyView> {
    const row = await tx.radiologyStudy.findFirstOrThrow({
      where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
      include: STUDY_INCLUDE,
    });
    return studyView(row);
  }

  private async audit(
    tx: TenantTx,
    actor: RadiologyActor,
    action: string,
    id: string,
    metadata: Prisma.InputJsonValue,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action,
        entityType: 'radiology_study',
        entityId: id,
        metadata,
      },
    });
  }
}
