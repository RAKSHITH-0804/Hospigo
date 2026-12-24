import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ClinicalSheet } from '@/components/print/clinical-sheet';
import { PrintBareMessage } from '@/components/print/print-bare';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { fetchLogoImageId, fetchPrintValues } from '@/lib/print/server';
import { buildRadiologyReportSheet } from '@/lib/radiology/typed-sheet';
import { apiRadiologyReportPrintData, type TypedReportData } from '@/lib/radiology/types';

const copy = staffCopy.radiology.typedPrint;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * A typed Radiology report as a bare printable document for the hidden print frame (direct printing: no preview page). It
 * prints on the hospital's letterhead (logo, name, address, contact and footer from its own print values), A4 portrait.
 * The API decides who may read the report (a doctor only for their own patients) and records the opening; a report that
 * is an uploaded file has no typed copy and says so.
 */
export default async function RadiologyReportPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireKind('HOSPITAL');
  if (session.permissions?.includes('radiology.report.read') !== true) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const { id } = await params;
  const hospitalName = session.hospitalName?.trim() || staffCopy.brand;
  const [result, logoImageId, values] = await Promise.all([
    fetchStaffOnServer<TypedReportData>(apiRadiologyReportPrintData(id)),
    fetchLogoImageId(),
    fetchPrintValues(),
  ]);
  if (result.status === 'notFound') {
    return <PrintBareMessage>{copy.notFound}</PrintBareMessage>;
  }
  if (result.status !== 'ok') {
    return <PrintBareMessage>{errorMessageFor(serverErrorCode(result))}</PrintBareMessage>;
  }
  return (
    <ClinicalSheet
      variant="report"
      data={buildRadiologyReportSheet({
        data: result.data,
        hospitalName,
        logoId: logoImageId,
        values,
      })}
    />
  );
}
