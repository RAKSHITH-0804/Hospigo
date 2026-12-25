import { ageParts, type AgeParts } from '../../common/age';
import type { TenantTx } from '../../database/tenant-db';
import type { AccessService } from '../access/access.service';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { scopeFilter, studyScope } from '../radiology-core/radiology-scope';

/** Everything a printed or PDF copy of a report needs about the scan, the patient and the doctor. */
export type ReportContent = {
  report: {
    id: string;
    studyId: string;
    version: number;
    format: string;
    isCurrent: boolean;
    findings: string | null;
    impression: string | null;
    reason: string | null;
    createdAt: Date;
    visitDoctorProfileId: string | null;
  };
  radiologistName: string;
  scan: { name: string; modality: string | null; doneAt: Date | null };
  patient: {
    uhid: string;
    name: string;
    gender: string | null;
    ageYears: number | null;
    age: AgeParts | null;
  };
  doctorName: string | null;
  branchName: string;
  visitDate: string;
};

const ymd = (d: Date) => ({
  year: d.getUTCFullYear(),
  month: d.getUTCMonth() + 1,
  day: d.getUTCDate(),
});

/**
 * One report with what its copy shows, for a person allowed to see it: radiology staff see every report of the branch, a
 * doctor only the reports of their own visits (anything else gives null, which the caller answers as "not found").
 */
export async function loadReportContent(
  tx: TenantTx,
  access: AccessService,
  actor: RadiologyActor,
  reportId: string,
  options: { anyDoctor?: boolean } = {},
): Promise<ReportContent | null> {
  const only: ReturnType<typeof scopeFilter> = options.anyDoctor
    ? {}
    : scopeFilter(await studyScope(tx, access, actor));
  if (!only) {
    return null;
  }
  const row = await tx.radiologyReport.findFirst({
    where: {
      id: reportId,
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      ...(only.visit ? { study: { visit: only.visit } } : {}),
    },
    select: {
      id: true,
      studyId: true,
      version: true,
      format: true,
      isCurrent: true,
      findings: true,
      impression: true,
      reason: true,
      createdAt: true,
      uploader: { select: { displayName: true } },
      study: {
        select: {
          nameSnapshot: true,
          modality: true,
          doneAt: true,
          visit: {
            select: {
              visitDate: true,
              doctorProfileId: true,
              branch: { select: { name: true } },
              doctor: { select: { user: { select: { displayName: true } } } },
              patient: {
                select: {
                  uhid: true,
                  name: true,
                  gender: true,
                  dateOfBirth: true,
                },
              },
            },
          },
        },
      },
    },
  });
  if (!row) {
    return null;
  }
  const visit = row.study.visit;
  const p = visit.patient;
  const age = p.dateOfBirth ? ageParts(ymd(p.dateOfBirth), ymd(visit.visitDate)) : null;
  return {
    report: {
      id: row.id,
      studyId: row.studyId,
      version: row.version,
      format: row.format,
      isCurrent: row.isCurrent,
      findings: row.findings,
      impression: row.impression,
      reason: row.reason,
      createdAt: row.createdAt,
      visitDoctorProfileId: visit.doctorProfileId,
    },
    radiologistName: row.uploader.displayName,
    scan: { name: row.study.nameSnapshot, modality: row.study.modality, doneAt: row.study.doneAt },
    patient: {
      uhid: p.uhid,
      name: p.name,
      gender: p.gender,
      ageYears: age ? age.years : null,
      age,
    },
    doctorName: visit.doctor?.user.displayName ?? null,
    branchName: visit.branch.name,
    visitDate: new Date(visit.visitDate).toISOString().slice(0, 10),
  };
}
