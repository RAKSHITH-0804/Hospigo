import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PrintStage } from '@/components/print/print-sheet';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { rxPrescriptionItems, type RxPrintData } from '@/lib/pharmacy/rx-print';
import { withExtraValues } from '@/lib/print/documents';
import {
  fetchLogoImageId,
  fetchPrintValues,
  fetchTemplate,
  readTemplate,
} from '@/lib/print/server';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';

const copy = staffCopy.print.prescription;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * The pharmacy copy of a prescription, for anyone who holds pharmacy.prescriptions.print (for example a
 * receptionist, so the patient can buy outside). It prints through the hospital's prescription template. The
 * API writes a PRINT row to the view log when it hands over the data and checks the branch and the permission.
 */
export default async function PharmacyPrescriptionPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireKind('HOSPITAL');
  if (!(session.permissions ?? []).includes(PHARMACY_PERMISSION.prescriptionsPrint)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const { id } = await params;
  const hospitalName = session.hospitalName?.trim() || staffCopy.brand;

  const [data, templateResult, logoImageId, extraValues] = await Promise.all([
    fetchStaffOnServer<RxPrintData>(`/pharmacy/prescriptions/${encodeURIComponent(id)}/print-data`),
    fetchTemplate('PRESCRIPTION'),
    fetchLogoImageId(),
    fetchPrintValues(),
  ]);

  if (data.status === 'notFound') {
    return <EmptyState title={copy.notFoundTitle} description={copy.notFoundDescription} />;
  }
  if (data.status !== 'ok') {
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(data))}</Alert>;
  }
  const template = readTemplate(templateResult);
  if (!template) {
    return (
      <Alert tone="danger">
        {errorMessageFor(
          templateResult.status === 'ok' ? 'UNKNOWN' : serverErrorCode(templateResult),
        )}
      </Alert>
    );
  }
  if (!template.enabled) {
    return <EmptyState title={copy.switchedOffTitle} description={copy.switchedOffDescription} />;
  }

  return (
    <div className="pb-rx-print">
      <PrintStage
        template={template}
        items={withExtraValues(rxPrescriptionItems({ hospitalName, data: data.data }), extraValues)}
        // the signature is the one the doctor had when the note was completed, never a newer one
        images={{ LOGO: logoImageId, SIGNATURE: data.data.doctor.signatureImageId }}
        title={copy.pageTitle}
        description={`${data.data.patient.name} · ${data.data.patient.uhid}`}
        backHref={pharmacyTabHref('inbox')}
        printLabel={copy.print}
      />
    </div>
  );
}
