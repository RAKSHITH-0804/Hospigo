import type { Metadata } from 'next';
import { PrintStage } from '@/components/print/print-sheet';
import { PrintBareMessage } from '@/components/print/print-bare';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { errorMessageFor } from '@/lib/patients/client';
import {
  API_PATIENTS,
  API_PATIENT_FORM_CONFIG,
  fetchStaffOnServer,
  serverErrorCode,
} from '@/lib/patients/server';
import type { FormConfigResponse, PatientDetail } from '@/lib/patients/types';
import { patientCardItems, withExtraValues } from '@/lib/print/documents';
import {
  fetchLogoImageId,
  fetchPrintValues,
  fetchTemplate,
  readTemplate,
} from '@/lib/print/server';

const copy = staffCopy.print.patientCard;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * The patient file label (a small gummed label) as a bare printable document for the hidden print frame. It prints
 * through the hospital's patient card template (10.2 x 5.3 cm by default).
 */
export default async function PatientCardPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission('patients.registry.read');
  const { id } = await params;
  const hospitalName = session.hospitalName?.trim() || staffCopy.brand;
  const [detail, templateResult, logoImageId, formConfig, extraValues] = await Promise.all([
    fetchStaffOnServer<PatientDetail>(`${API_PATIENTS}/${encodeURIComponent(id)}`),
    fetchTemplate('PATIENT_CARD'),
    fetchLogoImageId(),
    fetchStaffOnServer<FormConfigResponse>(API_PATIENT_FORM_CONFIG),
    fetchPrintValues(),
  ]);
  const formFields = formConfig.status === 'ok' ? formConfig.data.fields : [];

  if (detail.status === 'notFound') {
    return <PrintBareMessage>{copy.notFoundTitle}</PrintBareMessage>;
  }
  if (detail.status !== 'ok') {
    return <PrintBareMessage>{errorMessageFor(serverErrorCode(detail))}</PrintBareMessage>;
  }
  const template = readTemplate(templateResult);
  if (!template) {
    return (
      <PrintBareMessage>
        {errorMessageFor(
          templateResult.status === 'ok' ? 'UNKNOWN' : serverErrorCode(templateResult),
        )}
      </PrintBareMessage>
    );
  }
  if (!template.enabled) {
    return <PrintBareMessage>{copy.switchedOffTitle}</PrintBareMessage>;
  }
  return (
    <PrintStage
      bare
      template={template}
      items={withExtraValues(
        patientCardItems(detail.data, hospitalName, formFields, session.activeBranchName ?? null),
        extraValues,
      )}
      images={{ LOGO: logoImageId }}
      title={copy.title}
      printLabel={copy.print}
    />
  );
}
