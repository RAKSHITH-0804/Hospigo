import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb } from '../../database/tenant-db';
import { OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import { localDate } from '../opd-visits/opd-visits.service';
import { RADIOLOGY_AUDIT, RADIOLOGY_CONFIG as C } from '../radiology-core/radiology.config';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { conflict, invalid } from '../radiology-core/radiology-errors';

const MS_PER_DAY = 86_400_000;
export const REVIEW_SEARCH_MIN = 2;
export const REVIEW_SEARCH_MAX = 60;
export const REVIEW_SEARCH_LIMIT = 10;

/** Why a patient with a ready report cannot have a free Report review (stable codes; the web maps them to words). */
export type ReviewBlock = 'NO_RECENT_CONSULTATION' | 'ALREADY_RAISED';

export type ReviewCandidate = {
  patient: { id: string; uhid: string; name: string };
  /** Only readiness: no scan name and no report content (a nurse may see this). */
  reportReady: true;
  /** The consultation that ordered the scan, when a free review is possible. */
  eligible: boolean;
  orderingVisitId: string | null;
  doctorName: string | null;
  reason: ReviewBlock | null;
};

type OrderingVisit = {
  id: string;
  doctorName: string | null;
  completedAt: Date;
};

/**
 * Radiology batch 2 (item F): the Report review visit. After a consultation the doctor ordered a scan and the patient comes
 * back with the report. The old visit is completed and locked, so the reception or a nurse raises a visit of the type
 * REPORT_REVIEW linked to it: no token, no fee, no bill, written WAITING for the doctor of the earlier visit. It is free only
 * for a REPORTED scan of a consultation completed within the hospital's follow-up days (counted from the day that consultation
 * was completed); otherwise the patient needs a normal paid visit. The database checks the shape of the visit (same patient,
 * doctor and branch as the earlier visit, a reported scan, one review per earlier visit). The hospital, branch and user come
 * from the token.
 */
@Injectable()
export class RadiologyReviewsService {
  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Patients that match the search and have a report ready in this branch, with whether a free review is possible. */
  async candidates(
    actor: RadiologyActor,
    rawQuery: string | undefined,
  ): Promise<{ items: ReviewCandidate[] }> {
    const q = (rawQuery ?? '').trim();
    if (q.length < REVIEW_SEARCH_MIN || q.length > REVIEW_SEARCH_MAX) {
      return { items: [] };
    }
    return this.tenantDb.withTenant(async (tx) => {
      const patients = await tx.patient.findMany({
        where: {
          tenantId: actor.tenantId,
          isActive: true,
          OR: [
            { uhid: { startsWith: q, mode: 'insensitive' } },
            { name: { startsWith: q, mode: 'insensitive' } },
            { phone: { startsWith: q } },
          ],
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: REVIEW_SEARCH_LIMIT,
        select: { id: true, uhid: true, name: true },
      });
      if (patients.length === 0) {
        return { items: [] };
      }
      const window = await this.window(tx, actor);
      const items: ReviewCandidate[] = [];
      for (const p of patients) {
        const ready = await this.readyFor(tx, actor, p.id, window);
        if (!ready.hasReport) {
          continue;
        }
        const first = ready.eligible[0];
        items.push({
          patient: p,
          reportReady: true,
          eligible: first !== undefined,
          orderingVisitId: first?.id ?? null,
          doctorName: first?.doctorName ?? null,
          reason: first ? null : ready.blocked,
        });
      }
      return { items };
    });
  }

  async create(actor: RadiologyActor, body: unknown) {
    const b = (body ?? {}) as Record<string, unknown>;
    const patientId = typeof b.patientId === 'string' ? b.patientId.trim() : '';
    if (!C.idPattern.test(patientId)) {
      return invalid('patientId', 'REQUIRED');
    }
    let orderingVisitId: string | null = null;
    if (b.orderingVisitId !== undefined && b.orderingVisitId !== null && b.orderingVisitId !== '') {
      orderingVisitId = typeof b.orderingVisitId === 'string' ? b.orderingVisitId.trim() : '';
      if (!C.idPattern.test(orderingVisitId)) {
        return invalid('orderingVisitId', 'BAD_ID');
      }
    }
    try {
      return await this.createOnce(actor, patientId, orderingVisitId);
    } catch (error) {
      // two clicks at the same moment: the second meets the one-review-per-visit key and answers from the first
      const e = error as { code?: string; cause?: { code?: string } } | null;
      if (e?.code === 'P2002' || e?.code === '23505' || e?.cause?.code === '23505') {
        return this.createOnce(actor, patientId, orderingVisitId);
      }
      throw error;
    }
  }

  private async createOnce(
    actor: RadiologyActor,
    patientId: string,
    orderingVisitId: string | null,
  ) {
    return this.tenantDb.withTenant(async (tx) => {
      const patient = await tx.patient.findFirst({
        where: { id: patientId, tenantId: actor.tenantId, isActive: true },
        select: { id: true },
      });
      if (!patient) {
        return conflict('NO_REPORT_READY');
      }
      const window = await this.window(tx, actor);
      const ready = await this.readyFor(tx, actor, patient.id, window);
      if (!ready.hasReport) {
        return conflict('NO_REPORT_READY');
      }
      // a repeated click: the review of that visit already exists
      const chosenId = orderingVisitId ?? ready.eligible[0]?.id ?? null;
      if (chosenId) {
        const existing = await tx.opdVisit.findFirst({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            patientId: patient.id,
            visitType: 'REPORT_REVIEW',
            previousVisitId: chosenId,
            status: { not: 'CANCELLED' },
          },
          select: { id: true },
        });
        if (existing) {
          return { replayed: true, visitId: existing.id };
        }
      }
      const pick = ready.eligible.find((v) => v.id === chosenId);
      if (!pick) {
        if (ready.blocked === 'ALREADY_RAISED') {
          // a second click (or another person at the same moment) while the review is still open: the same visit
          const open = await tx.opdVisit.findFirst({
            where: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              patientId: patient.id,
              visitType: 'REPORT_REVIEW',
              status: { in: ['WAITING', 'IN_CONSULTATION'] },
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true },
          });
          if (open) {
            return { replayed: true, visitId: open.id };
          }
        }
        return conflict(ready.blocked);
      }
      const ordering = await tx.opdVisit.findFirst({
        where: { id: pick.id, tenantId: actor.tenantId, branchId: actor.branchId },
        select: { id: true, doctorProfileId: true },
      });
      if (!ordering?.doctorProfileId) {
        return conflict('NO_RECENT_CONSULTATION');
      }
      const now = this.clock.now();
      const visit = await tx.opdVisit.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          patientId: patient.id,
          doctorProfileId: ordering.doctorProfileId,
          visitType: 'REPORT_REVIEW',
          visitDate: window.today,
          status: 'WAITING',
          queuedAt: now,
          previousVisitId: ordering.id,
          createdBy: actor.userId,
        },
        select: { id: true },
      });
      // ids and a count only: no patient value, no scan name
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: RADIOLOGY_AUDIT.reportReviewCreate,
          entityType: 'opd_visit',
          entityId: visit.id,
          metadata: { previousVisitId: ordering.id },
        },
      });
      return { replayed: false, visitId: visit.id };
    });
  }

  private async window(
    tx: Parameters<Parameters<TenantDb['withTenant']>[0]>[0],
    actor: RadiologyActor,
  ) {
    const settings = await tx.opdSettings.findUnique({ where: { tenantId: actor.tenantId } });
    const today = localDate(this.clock.now(), settings?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone);
    return {
      today,
      timeZone: settings?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone,
      days: settings?.followUpFreeDays ?? OPD_SETTINGS_DEFAULTS.followUpFreeDays,
    };
  }

  /**
   * The patient's REPORTED scans in this branch, and which of their ordering visits can have a free review: a completed
   * consultation (NEW or FOLLOW_UP, with its doctor) completed within the follow-up days, with no live review yet.
   */
  private async readyFor(
    tx: Parameters<Parameters<TenantDb['withTenant']>[0]>[0],
    actor: RadiologyActor,
    patientId: string,
    window: { today: Date; timeZone: string; days: number },
  ): Promise<{ hasReport: boolean; eligible: OrderingVisit[]; blocked: ReviewBlock }> {
    const studies = await tx.radiologyStudy.findMany({
      where: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        patientId,
        status: 'REPORTED',
      },
      select: {
        visit: {
          select: {
            id: true,
            visitType: true,
            status: true,
            completedAt: true,
            doctorProfileId: true,
            doctor: { select: { user: { select: { displayName: true } } } },
          },
        },
      },
    });
    if (studies.length === 0) {
      return { hasReport: false, eligible: [], blocked: 'NO_RECENT_CONSULTATION' };
    }
    const byId = new Map<string, OrderingVisit>();
    let sawRecent = false;
    for (const s of studies) {
      const v = s.visit;
      if (
        (v.visitType !== 'NEW' && v.visitType !== 'FOLLOW_UP') ||
        v.status !== 'COMPLETED' ||
        !v.completedAt ||
        !v.doctorProfileId
      ) {
        continue;
      }
      const completedDay = localDate(v.completedAt, window.timeZone);
      const daysSince = Math.floor((window.today.getTime() - completedDay.getTime()) / MS_PER_DAY);
      if (daysSince > window.days) {
        continue;
      }
      sawRecent = true;
      byId.set(v.id, {
        id: v.id,
        doctorName: v.doctor?.user.displayName ?? null,
        completedAt: v.completedAt,
      });
    }
    const live = byId.size
      ? await tx.opdVisit.findMany({
          where: {
            tenantId: actor.tenantId,
            visitType: 'REPORT_REVIEW',
            previousVisitId: { in: [...byId.keys()] },
            status: { not: 'CANCELLED' },
          },
          select: { previousVisitId: true },
        })
      : [];
    const taken = new Set(live.map((l) => l.previousVisitId));
    const eligible = [...byId.values()]
      .filter((v) => !taken.has(v.id))
      .sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime());
    return {
      hasReport: true,
      eligible,
      blocked: sawRecent ? 'ALREADY_RAISED' : 'NO_RECENT_CONSULTATION',
    };
  }
}
