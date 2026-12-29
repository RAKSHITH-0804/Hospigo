import type { Metadata } from 'next';
import { RadiologyWorklist } from '@/components/radiology/radiology-worklist';
import { RADIOLOGY_PERMISSION } from '@/config/radiology-permissions';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { API_RADIOLOGY_STUDIES, type StudiesResponse } from '@/lib/radiology/types';

export const metadata: Metadata = { title: staffCopy.radiology.pageTitles.worklist };

/** Radiology, Scan work list: the paid scans still to do (the API checks the permission and every step). */
export default async function RadiologyWorklistPage() {
  const session = await requirePermission(RADIOLOGY_PERMISSION.worklistRead);
  const held = new Set(session.permissions ?? []);
  const [result, other] = await Promise.all([
    fetchStaffOnServer<StudiesResponse>(`${API_RADIOLOGY_STUDIES}?status=BILLED,IN_PROGRESS`),
    // only its total is used: the count on the Done tab
    fetchStaffOnServer<StudiesResponse>(`${API_RADIOLOGY_STUDIES}?status=DONE,REPORTED&pageSize=1`),
  ]);
  return (
    <RadiologyWorklist
      initial={result.status === 'ok' ? result.data : null}
      initialErrorCode={result.status === 'ok' ? null : serverErrorCode(result)}
      otherTotal={other.status === 'ok' ? other.data.total : undefined}
      canPerform={held.has(RADIOLOGY_PERMISSION.scanPerform)}
      report={{
        read: held.has(RADIOLOGY_PERMISSION.reportRead),
        upload: held.has(RADIOLOGY_PERMISSION.reportUpload),
        version: held.has(RADIOLOGY_PERMISSION.reportVersion),
        type: held.has(RADIOLOGY_PERMISSION.reportReplace),
        share: held.has(RADIOLOGY_PERMISSION.reportShare),
      }}
    />
  );
}
