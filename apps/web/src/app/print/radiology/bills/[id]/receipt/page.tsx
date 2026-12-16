import type { Metadata } from 'next';
import { RadiologyReceipt } from '@/components/radiology/radiology-receipt';
import { PrintBareMessage } from '@/components/print/print-bare';
import { opdWebConfig } from '@/config/opd';
import { RADIOLOGY_PERMISSION } from '@/config/radiology-permissions';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { errorMessageFor } from '@/lib/patients/client';
import { slipPageRule } from '@/lib/patients/format';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { apiRadiologyBillPrintData, type RadiologyPrintData } from '@/lib/radiology/types';

export const metadata: Metadata = { title: staffCopy.radiology.receipt.pageTitle };

/**
 * Receipt of ONE scan bill, as a bare printable document for the hidden print frame (direct printing: no preview page).
 * It asks for the same login and permission as the bill list; every print is recorded by the API and a later print
 * says DUPLICATE.
 */
export default async function RadiologyReceiptPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePermission(RADIOLOGY_PERMISSION.billsRead);
  const { id } = await params;
  const hospitalName = session.hospitalName?.trim() || staffCopy.brand;
  const result = await fetchStaffOnServer<RadiologyPrintData>(apiRadiologyBillPrintData(id));
  if (result.status === 'notFound') {
    return <PrintBareMessage>{staffCopy.radiology.receipt.notFound}</PrintBareMessage>;
  }
  if (result.status !== 'ok') {
    return <PrintBareMessage>{errorMessageFor(serverErrorCode(result))}</PrintBareMessage>;
  }
  return (
    <div className="print-bare" data-print-ready="true">
      <style>{slipPageRule(opdWebConfig.receiptPaperSize, opdWebConfig.receiptPageMargin)}</style>
      <RadiologyReceipt data={result.data} hospitalName={hospitalName} />
    </div>
  );
}
