import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import type { Actor } from '../opd-visits/opd-visits.service';
import { ownDoctorId } from './clinical-visit';
import { effectiveSnapshotOf, type NoteSnapshot } from './consultation.service';
import { OPD_CLINICAL_AUDIT } from './opd-clinical.config';
import { InkService } from './ink/ink.service';
import type { InkColumn } from './ink/ink.config';
import type { InkDoc } from './ink/strokes';
import { clinicalError, ClinicalErrorCode as E } from './opd-clinical.errors';

const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

/** Most visits one call returns: "the full history at once" without an endless answer. */
export const HISTORY_MAX_VISITS = 200;
/** A viewer is written to the log at most once in this time for one patient. */
export const HISTORY_LOG_WINDOW_MS = 60 * 60 * 1000;

export type PatientHistoryVisit = {
  visitId: string;
  visitDate: string;
  status: string;
  branch: { id: string; name: string };
  doctor: { id: string; name: string };
  receptionSymptoms: string | null;
  consultation: null | {
    complaints: string | null;
    diagnosis: string | null;
    advice: string | null;
    followUpDate: string | null;
    completed: boolean;
    amended: boolean;
  };
  prescription: NoteSnapshot['prescription'];
};

export type VisitSummaryView = {
  visitId: string;
  visitDate: string;
  visitType: string;
  previousVisitId: string | null;
  branch: { id: string; name: string };
  doctor: { id: string; name: string };
  receptionSymptoms: string | null;
  consultation: {
    complaints: string | null;
    diagnosis: string | null;
    advice: string | null;
    followUpDate: string | null;
    amended: boolean;
  };
  prescription: NoteSnapshot['prescription'];
  tests: Array<{ name: string; status: string }>;
  /** Pen writing as strokes, by note block (only the blocks that were written with the pen). */
  ink: Partial<Record<Extract<InkColumn, 'complaints' | 'diagnosis' | 'advice'>, InkDoc>>;
};

/**
 * Step 2.1b: a doctor (or the Indigo Owner) reads one patient of the hospital with the whole history,
 * read-only, across all branches and doctors. The permission patients.history.view_all decides who.
 * The view is written to the append-only patient_view_log (ids only), unless the reader is the
 * assigned doctor with an open visit of that patient, and at most once an hour per reader and patient.
 */
@Injectable()
export class PatientHistoryService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly ink: InkService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async history(
    patientId: string,
    actor: Actor,
  ): Promise<{ patientId: string; logged: boolean; visits: PatientHistoryVisit[] }> {
    return this.tenantDb.withTenant(async (tx) => {
      const patient = await tx.patient.findFirst({
        where: { id: patientId, tenantId: actor.tenantId },
        select: { id: true },
      });
      if (!patient) {
        throw clinicalError(404, E.VISIT_NOT_FOUND);
      }

      const logged = await this.logView(tx, actor, patientId);

      const visits = await tx.opdVisit.findMany({
        // a reception scan order has no consultation to show
        where: { tenantId: actor.tenantId, patientId, visitType: { not: 'SCAN_ORDER' } },
        orderBy: [{ visitDate: 'desc' }, { createdAt: 'desc' }],
        take: HISTORY_MAX_VISITS,
        select: {
          id: true,
          visitDate: true,
          status: true,
          receptionSymptoms: true,
          branch: { select: { id: true, name: true } },
          doctor: { select: { id: true, user: { select: { displayName: true } } } },
          consultation: {
            include: {
              prescriptionItems: { orderBy: { lineNo: 'asc' } },
              versions: {
                orderBy: { versionNo: 'asc' },
                select: { versionNo: true, snapshot: true },
              },
            },
          },
        },
      });
      return {
        patientId,
        logged,
        visits: visits.flatMap((v): PatientHistoryVisit[] => {
          if (!v.doctor) {
            return [];
          }
          const note = v.consultation;
          const now = note ? effectiveSnapshotOf(note) : null;
          return [
            {
              visitId: v.id,
              visitDate: isoDate(v.visitDate),
              status: v.status,
              branch: v.branch,
              doctor: { id: v.doctor.id, name: v.doctor.user.displayName },
              receptionSymptoms: v.receptionSymptoms,
              consultation:
                note && now
                  ? {
                      complaints: now.complaints,
                      diagnosis: now.diagnosis,
                      advice: now.advice,
                      followUpDate: now.followUpDate,
                      completed: note.status === 'COMPLETED',
                      amended: note.versions.length > 0,
                    }
                  : null,
              prescription: now ? now.prescription : [],
            },
          ];
        }),
      };
    });
  }

  /** The viewer is written to the access log (ids only), unless it is the assigned doctor with an open visit of the patient; at most once an hour. */
  private async logView(tx: TenantTx, actor: Actor, patientId: string): Promise<boolean> {
    const own = await ownDoctorId(tx, actor);
    const openVisit = own
      ? await tx.opdVisit.findFirst({
          where: {
            tenantId: actor.tenantId,
            patientId,
            doctorProfileId: own,
            status: { in: ['WAITING', 'IN_CONSULTATION'] },
          },
          select: { id: true },
        })
      : null;
    if (openVisit) {
      return false;
    }
    const since = new Date(this.clock.now().getTime() - HISTORY_LOG_WINDOW_MS);
    const recent = await tx.patientViewLog.findFirst({
      where: {
        tenantId: actor.tenantId,
        viewerUserId: actor.userId,
        patientId,
        createdAt: { gte: since },
      },
      select: { id: true },
    });
    if (recent) {
      return false;
    }
    await tx.patientViewLog.create({
      data: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        viewerUserId: actor.userId,
        patientId,
      },
    });
    return true;
  }

  /**
   * The read-only summary of ONE completed visit of a patient (the Consultation view on the patient page): what the patient
   * told, the diagnosis, advice, the prescription, the tests that were ordered (names only) and the pen writing as strokes. It
   * works for every visit type that has a completed consultation (a normal visit and a Report review visit); a reception
   * scan order has none and answers 404. A person who may read any patient's whole history (patients.history.view_all) may
   * open any visit of the patient in any branch; a person who may only print clinical data (opd.prints.clinical) only a
   * visit of the active branch. Every read is audited (ids and field names, never the text) and, for the history right,
   * written to the patient access log like the whole history is.
   */
  async visitSummary(patientId: string, visitId: string, actor: Actor): Promise<VisitSummaryView> {
    return this.tenantDb.withTenant(async (tx) => {
      const viewAll = await this.access.can('patients.history.view_all', actor.branchId);
      const printOnly =
        !viewAll && (await this.access.can('opd.prints.clinical', actor.branchId, 'OPD'));
      if (!viewAll && !printOnly) {
        throw clinicalError(403, E.VISIT_NOT_FOUND);
      }
      const visit = await tx.opdVisit.findFirst({
        where: {
          id: visitId,
          tenantId: actor.tenantId,
          patientId,
          visitType: { not: 'SCAN_ORDER' },
          ...(viewAll ? {} : { branchId: actor.branchId }),
        },
        select: {
          id: true,
          visitDate: true,
          visitType: true,
          status: true,
          previousVisitId: true,
          receptionSymptoms: true,
          branch: { select: { id: true, name: true } },
          doctor: { select: { id: true, user: { select: { displayName: true } } } },
          consultation: {
            include: {
              prescriptionItems: { orderBy: { lineNo: 'asc' } },
              versions: {
                orderBy: { versionNo: 'asc' },
                select: { versionNo: true, snapshot: true },
              },
            },
          },
        },
      });
      if (!visit || !visit.doctor) {
        throw clinicalError(404, E.VISIT_NOT_FOUND);
      }
      const note = visit.consultation;
      if (visit.status !== 'COMPLETED' || !note || note.status !== 'COMPLETED') {
        throw clinicalError(409, E.VISIT_NOT_COMPLETED, { status: visit.status });
      }
      if (viewAll) {
        await this.logView(tx, actor, patientId);
      }
      const now = effectiveSnapshotOf(note);
      const tests = await tx.investigationOrder.findMany({
        where: { tenantId: actor.tenantId, visitId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { nameSnapshot: true, status: true },
      });
      const live = await this.ink.view(tx, actor.tenantId, note.id);
      const ink: VisitSummaryView['ink'] = {};
      for (const column of ['complaints', 'diagnosis', 'advice'] as const) {
        const field = live[column];
        if (field && field.source === 'PEN' && field.strokes) {
          ink[column] = field.strokes;
        }
      }
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: OPD_CLINICAL_AUDIT.summaryRead,
          entityType: 'opd_visit',
          entityId: visit.id,
          metadata: { visitType: visit.visitType, penFields: Object.keys(ink) },
        },
      });
      return {
        visitId: visit.id,
        visitDate: isoDate(visit.visitDate),
        visitType: visit.visitType,
        previousVisitId: visit.previousVisitId,
        branch: visit.branch,
        doctor: { id: visit.doctor.id, name: visit.doctor.user.displayName },
        receptionSymptoms: visit.receptionSymptoms,
        consultation: {
          complaints: now.complaints,
          diagnosis: now.diagnosis,
          advice: now.advice,
          followUpDate: now.followUpDate,
          amended: note.versions.length > 0,
        },
        prescription: now.prescription,
        tests: tests.map((t) => ({ name: t.nameSnapshot, status: t.status })),
        ink,
      };
    });
  }
}
