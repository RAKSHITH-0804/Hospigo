import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { VisitReceipt } from '@/components/opd/visit-receipt';
import { PrintBareMessage } from '@/components/print/print-bare';
import { PrintStage } from '@/components/print/print-sheet';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import type { VisitView } from '@/lib/opd/types';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { investigationBillItems, withExtraValues } from '@/lib/print/documents';
import {
  fetchLogoImageId,
  fetchPrintValues,
  fetchTemplate,
  readTemplate,
} from '@/lib/print/server';
import { apiInvestigationBillPrintData, type InvestigationPrintData } from '@/lib/radiology/types';

export const metadata: Metadata = { title: staffCopy.investigations.print.pageTitle };

/**
 * The printed bill of lab tests, scans or both, as a bare document for the hidden print frame (direct printing: no
 * preview page). It uses the hospital's own TESTS_RECEIPT design (logo, name, address, phone, licence numbers; A5
 * landscape), the same as the OPD tests receipt. It asks for the same login and a bill-reading permission; every print is
 * recorded by the API and a later print says DUPLICATE.
 */
export default async function InvestigationReceiptPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireKind('HOSPITAL');
  const may = (code: string) => session.permissions?.includes(code) === true;
  if (!may('opd.billing.read') && !may('radiology.bills.read')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const { id } = await params;
  const hospitalName = session.hospitalName?.trim() || staffCopy.brand;

  const [result, templateResult, logoImageId, extraValues] = await Promise.all([
    fetchStaffOnServer<InvestigationPrintData>(apiInvestigationBillPrintData(id)),
    fetchTemplate('TESTS_RECEIPT'),
    fetchLogoImageId(),
    fetchPrintValues(),
  ]);
  if (result.status === 'notFound') {
    return <PrintBareMessage>{staffCopy.investigations.print.notFound}</PrintBareMessage>;
  }
  if (result.status !== 'ok') {
    return <PrintBareMessage>{errorMessageFor(serverErrorCode(result))}</PrintBareMessage>;
  }
  const data = result.data;
  const template = readTemplate(templateResult);
  if (template?.enabled) {
    return (
      <PrintStage
        bare
        template={template}
        items={withExtraValues(investigationBillItems(data, hospitalName, template), extraValues)}
        images={{ LOGO: logoImageId }}
        title={staffCopy.investigations.print.title}
        printLabel={staffCopy.opd.receipt.print}
      />
    );
  }
  // the hospital switched its design off: the plain receipt of the visit, as OPD does
  const visitLike = {
    bill: data.bill,
    token: null,
    patient: data.patient,
    doctor: data.doctorName ? { name: data.doctorName } : null,
    visitDate: data.visitDate,
    branch: { name: data.branchName },
  } as unknown as VisitView;
  return (
    <div className="print-bare" data-print-ready="true">
      <VisitReceipt visit={visitLike} hospitalName={hospitalName} />
    </div>
  );
}
