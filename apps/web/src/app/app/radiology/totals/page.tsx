import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { RadiologyTotals } from '@/components/radiology/radiology-totals';
import { RADIOLOGY_PERMISSION as P } from '@/config/radiology-permissions';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { API_RADIOLOGY_SUMMARY, type SummaryResponse } from '@/lib/radiology/types';

export const metadata: Metadata = { title: staffCopy.radiology.pageTitles.totals };

/** Radiology, Totals: sales and counts for the admin only. The API sends nothing without radiology.reports.read. */
export default async function RadiologyTotalsPage() {
  const session = await requireKind('HOSPITAL');
  if (!(session.permissions ?? []).includes(P.reportsRead)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const result = await fetchStaffOnServer<SummaryResponse>(API_RADIOLOGY_SUMMARY);
  return (
    <RadiologyTotals
      initial={result.status === 'ok' ? result.data : null}
      initialError={result.status === 'ok' ? null : serverErrorCode(result)}
    />
  );
}
