import type { Metadata } from 'next';
import { VisitReceipt } from '@/components/opd/visit-receipt';
import { PrintBareMessage } from '@/components/print/print-bare';
import { PrintStage } from '@/components/print/print-sheet';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { apiVisitPath } from '@/lib/opd/server';
import type { VisitView } from '@/lib/opd/types';
import { errorMessageFor } from '@/lib/patients/client';
import { slipPageRule } from '@/lib/patients/format';
import { receiptItems, withExtraValues } from '@/lib/print/documents';
import {
  fetchLogoImageId,
  fetchPrintValues,
  fetchTemplate,
  readTemplate,
} from '@/lib/print/server';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.opd.receipt.pageTitle };

/**
 * The fee receipt, as a bare printable document for the hidden print frame (no sidebar, top bar, buttons or
 * links). It needs the normal login and the same permission as before (opd.visits.read). Nothing here is shown in the
 * app: people print it from the Visits list, the Bills list and the after-payment screen.
 */
export default async function VisitReceiptPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePermission('opd.visits.read');
  const { id } = await params;
  const hospitalName = session.hospitalName?.trim() || staffCopy.brand;
  const [visit, templateResult, logoImageId, extraValues] = await Promise.all([
    fetchStaffOnServer<VisitView>(apiVisitPath(id)),
    fetchTemplate('RECEIPT'),
    fetchLogoImageId(),
    fetchPrintValues(),
  ]);

  if (visit.status === 'notFound') {
    return <PrintBareMessage>{staffCopy.opd.receipt.notFoundTitle}</PrintBareMessage>;
  }
  if (visit.status !== 'ok') {
    return <PrintBareMessage>{errorMessageFor(serverErrorCode(visit))}</PrintBareMessage>;
  }

  // The hospital's receipt template decides the paper and layout. Without a usable template (or
  // when the hospital switched it off, or there is no bill) the older simple receipt is printed.
  const template = readTemplate(templateResult);
  if (template?.enabled && visit.data.bill) {
    return (
      <PrintStage
        bare
        template={template}
        items={withExtraValues(receiptItems(visit.data, hospitalName), extraValues)}
        images={{ LOGO: logoImageId }}
        title={staffCopy.opd.receipt.title}
        printLabel={staffCopy.opd.receipt.print}
      />
    );
  }

  return (
    <div className="print-bare" data-print-ready="true">
      {/* @page cannot use CSS variables reliably, so the size is injected from config. */}
      <style>{slipPageRule(opdWebConfig.receiptPaperSize, opdWebConfig.receiptPageMargin)}</style>
      <VisitReceipt visit={visit.data} hospitalName={hospitalName} />
    </div>
  );
}
