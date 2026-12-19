import type { Metadata } from 'next';
import { ClinicalSheet } from '@/components/print/clinical-sheet';
import { PrintBareMessage } from '@/components/print/print-bare';
import { staffCopy } from '@/config/staff-copy';
import { fetchClinicalForPrint, requireClinicalPrint } from '@/lib/opd/print-access';
import { errorMessageFor } from '@/lib/patients/client';
import { serverErrorCode } from '@/lib/patients/server';
import { buildPrescription } from '@/lib/print/clinical-sheet';
import {
  fetchLogoImageId,
  fetchPrintValues,
  fetchTemplate,
  readTemplate,
} from '@/lib/print/server';

const copy = staffCopy.print.prescription;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * The prescription of a COMPLETED consultation as a bare printable document for the hidden print frame: the slim page
 * that goes to the pharmacy (header, doctor, patient, the Rx mark, the medicines as a table, the instructions, the
 * signature). No diagnosis or advice here: those are on the patient report. Same login and permission as before.
 */
export default async function PrescriptionPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireClinicalPrint();
  const { id } = await params;
  const hospitalName = session.hospitalName?.trim() || staffCopy.brand;

  const [{ consult }, templateResult, logoImageId, values] = await Promise.all([
    fetchClinicalForPrint(id, session.permissions ?? []),
    fetchTemplate('PRESCRIPTION'),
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
  // The hospital can switch the prescription off; its template also gives the paper (A5 by default).
  const template = readTemplate(templateResult);
  if (template && !template.enabled) {
    return <PrintBareMessage>{copy.switchedOffTitle}</PrintBareMessage>;
  }

  return (
    <ClinicalSheet
      variant="prescription"
      data={buildPrescription({
        consultation: consult.data,
        hospitalName,
        logoId: logoImageId,
        values,
        template,
        amended: consult.data.consultation?.amended === true,
      })}
    />
  );
}
