import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { RadiologyReports } from '@/components/radiology/radiology-reports';
import { RADIOLOGY_PERMISSION as P } from '@/config/radiology-permissions';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { API_RADIOLOGY_STUDIES, type StudiesResponse } from '@/lib/radiology/types';

export const metadata: Metadata = { title: staffCopy.radiology.pageTitles.reports };

/** Radiology, Scan reports: finished scans waiting for a report, and the reported ones (the API checks every step). */
export default async function RadiologyReportsPage() {
  const session = await requireKind('HOSPITAL');
  const held = new Set(session.permissions ?? []);
  // the list of every scan of the branch is for the people who work on scans (the API checks it again)
  if (!held.has(P.reportUpload) && !(held.has(P.worklistRead) && held.has(P.reportRead))) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const result = await fetchStaffOnServer<StudiesResponse>(`${API_RADIOLOGY_STUDIES}?status=DONE`);
  return (
    <RadiologyReports
      initial={result.status === 'ok' ? result.data : null}
      initialErrorCode={result.status === 'ok' ? null : serverErrorCode(result)}
      canUpload={held.has(P.reportUpload)}
      canVersion={held.has(P.reportVersion)}
      canType={held.has(P.reportReplace)}
      canRead={held.has(P.reportRead)}
      canShare={held.has(P.reportShare)}
    />
  );
}
