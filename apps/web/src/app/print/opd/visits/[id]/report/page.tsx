import type { Metadata } from 'next';
import { ClinicalSheet } from '@/components/print/clinical-sheet';
import { PrintBareMessage } from '@/components/print/print-bare';
import { staffCopy } from '@/config/staff-copy';
import { fetchClinicalForPrint, requireClinicalPrint } from '@/lib/opd/print-access';
import { apiVisitTestsPath } from '@/lib/opd/server';
import type { VisitTestsResponse } from '@/lib/opd/tests-types';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { buildPatientReport } from '@/lib/print/clinical-sheet';
import {
  fetchLogoImageId,
  fetchPrintValues,
  fetchTemplate,
  readTemplate,
} from '@/lib/print/server';

const copy = staffCopy.print.patientReport;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * The patient report: the patient's own copy of a COMPLETED consultation, as a bare printable document for the hidden
 * print frame. Everything on one flowing page (vitals, symptoms, diagnosis, lab tests, medicines, advice, follow-up);
 * a section with nothing in it is left out. Vitals and ordered tests are added when the person may read them; the API
 * decides access. The slim prescription for the pharmacy is a separate document.
 */
export default async function PatientReportPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireClinicalPrint();
  const { id } = await params;
  const permissions = session.permissions ?? [];
  const hospitalName = session.hospitalName?.trim() || staffCopy.brand;

  const [{ consult, vitals }, tests, templateResult, logoImageId, values] = await Promise.all([
    fetchClinicalForPrint(id, permissions),
    permissions.includes('opd.investigations.order')
      ? fetchStaffOnServer<VisitTestsResponse>(apiVisitTestsPath(id))
      : Promise.resolve(null),
    fetchTemplate('PATIENT_REPORT'),
    fetchLogoImageId(),
    fetchPrintValues(),
  ]);

  if (consult.status === 'notFound') {
    return <PrintBareMessage>{copy.notFoundTitle}</PrintBareMessage>;
  }
  // the print route answers 409 for a visit whose consultation is not completed: say so in plain words
  if (consult.status === 'error' && consult.apiCode === 'VISIT_NOT_COMPLETED') {
    return <PrintBareMessage withBack>{copy.notReadyTitle}</PrintBareMessage>;
  }
  if (consult.status !== 'ok') {
    return <PrintBareMessage>{errorMessageFor(serverErrorCode(consult))}</PrintBareMessage>;
  }
  if (
    consult.data.visit.status !== 'COMPLETED' ||
    consult.data.consultation?.status !== 'COMPLETED'
  ) {
    return <PrintBareMessage withBack>{copy.notReadyTitle}</PrintBareMessage>;
  }
  const template = readTemplate(templateResult);
  if (template && !template.enabled) {
    return <PrintBareMessage>{copy.switchedOffTitle}</PrintBareMessage>;
  }

  return (
    <ClinicalSheet
      variant="report"
      data={buildPatientReport({
        consultation: consult.data,
        hospitalName,
        logoId: logoImageId,
        values,
        template,
        amended: consult.data.consultation?.amended === true,
        vitals: vitals?.status === 'ok' ? vitals.data : null,
        tests: tests?.status === 'ok' ? tests.data : null,
      })}
    />
  );
}
