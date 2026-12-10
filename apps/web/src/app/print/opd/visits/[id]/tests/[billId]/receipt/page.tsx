import type { Metadata } from 'next';
import { VisitReceipt } from '@/components/opd/visit-receipt';
import { PrintBareMessage } from '@/components/print/print-bare';
import { PrintStage } from '@/components/print/print-sheet';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { apiVisitPath, apiVisitTestsPath } from '@/lib/opd/server';
import type { VisitTestsResponse } from '@/lib/opd/tests-types';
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
 * Receipt of ONE investigations bill, as a bare printable document for the hidden print frame. Uses the
 * TESTS_RECEIPT design (and hospital logo) when the hospital has one; otherwise the simple receipt.
 */
export default async function TestsReceiptPrintPage({
  params,
}: {
  params: Promise<{ id: string; billId: string }>;
}) {
  const session = await requirePermission('opd.billing.read');
  const { id, billId } = await params;
  const hospitalName = session.hospitalName?.trim() || staffCopy.brand;

  const [visit, tests, templateResult, logoImageId, extraValues] = await Promise.all([
    fetchStaffOnServer<VisitView>(apiVisitPath(id)),
    fetchStaffOnServer<VisitTestsResponse>(apiVisitTestsPath(id)),
    fetchTemplate('TESTS_RECEIPT'),
    fetchLogoImageId(),
    fetchPrintValues(),
  ]);

  if (visit.status === 'notFound' || tests.status === 'notFound') {
    return <PrintBareMessage>{staffCopy.opd.receipt.notFoundTitle}</PrintBareMessage>;
  }
  for (const failed of [visit, tests]) {
    if (failed.status !== 'ok') {
      return <PrintBareMessage>{errorMessageFor(serverErrorCode(failed))}</PrintBareMessage>;
    }
  }
  if (visit.status !== 'ok' || tests.status !== 'ok') {
    return null;
  }

  const bill = tests.data.bills?.find((b) => b.id === billId) ?? null;
  if (!bill) {
    return <PrintBareMessage>{staffCopy.opd.receipt.notFoundTitle}</PrintBareMessage>;
  }

  const visitForPrint: VisitView = { ...visit.data, bill, token: null };
  const template = readTemplate(templateResult);
  if (template?.enabled) {
    return (
      <PrintStage
        bare
        template={template}
        items={withExtraValues(receiptItems(visitForPrint, hospitalName), extraValues)}
        images={{ LOGO: logoImageId }}
        title={staffCopy.opd.receipt.title}
        printLabel={staffCopy.opd.receipt.print}
      />
    );
  }

  return (
    <div className="print-bare" data-print-ready="true">
      <style>{slipPageRule(opdWebConfig.receiptPaperSize, opdWebConfig.receiptPageMargin)}</style>
      <VisitReceipt visit={visitForPrint} hospitalName={hospitalName} />
    </div>
  );
}
