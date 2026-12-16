import type { TenantTx } from '../../database/tenant-db';
import type { AccessService } from '../access/access.service';
import type { RadiologyActor } from './radiology-actor';
import { RADIOLOGY_MODULE_CODE, RADIOLOGY_PERMISSION as P } from './radiology.config';

/**
 * Who sees which scans and reports. Radiology staff (the work list, the radiologist, the admin) and the reception (the scan
 * status list and the bills) see every scan of the active branch; the route's own permission still decides what they may do. Anyone else who may read reports (a doctor) sees ONLY the scans of the visits that are their own; a
 * person with no doctor profile sees none. The rule is applied in every route that returns a scan or a report file.
 */
export type StudyScope = { all: true } | { all: false; ownDoctorId: string | null };

export async function studyScope(
  tx: TenantTx,
  access: AccessService,
  actor: RadiologyActor,
): Promise<StudyScope> {
  const staff = await Promise.all(
    [P.worklistRead, P.reportUpload, P.reportsRead, P.statusRead, P.billsRead].map((code) =>
      access.can(code, actor.branchId, RADIOLOGY_MODULE_CODE),
    ),
  );
  if (staff.some(Boolean)) {
    return { all: true };
  }
  const profile = await tx.doctorProfile.findFirst({
    where: { tenantId: actor.tenantId, userId: actor.userId },
    select: { id: true },
  });
  return { all: false, ownDoctorId: profile?.id ?? null };
}

/** The extra filter a scope puts on a study query (a person with no scope at all matches nothing). */
export function scopeFilter(scope: StudyScope): { visit?: { doctorProfileId: string } } | null {
  if (scope.all) {
    return {};
  }
  return scope.ownDoctorId ? { visit: { doctorProfileId: scope.ownDoctorId } } : null;
}
