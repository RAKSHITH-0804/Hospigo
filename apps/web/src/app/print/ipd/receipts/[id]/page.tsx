import type { Metadata } from 'next';
import { DepositReceiptSheet } from '@/components/ipd/deposit-receipt';
import { PrintBareMessage } from '@/components/print/print-bare';
import { clinicalSheetConfig } from '@/config/print';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { requireModule } from '@/lib/auth/module-guard';
import { IPD_API, type DepositReceipt } from '@/lib/ipd/types';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { fetchPrintValues } from '@/lib/print/server';
import { hospitalTerms } from '@/lib/terminology/server';
import { enterTerms } from '@/lib/terminology/terms-server';

export const metadata: Metadata = { title: staffCopy.ipd.receipt.title };

/**
 * A deposit receipt (A5) as a bare printable document for the hidden print frame: no preview page. The
 * hospital's address and contact come from Settings, Print values; English only.
 */
export default async function DepositReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requireModule('IPD');
  const session = await requirePermission('ipd.deposits.collect');
  enterTerms(await hospitalTerms(session.id));
  const { id } = await params;
  const [receipt, values] = await Promise.all([
    fetchStaffOnServer<DepositReceipt>(`${IPD_API.receipts}/${encodeURIComponent(id)}/print`),
    fetchPrintValues(),
  ]);
  if (receipt.status === 'notFound') {
    return <PrintBareMessage>{staffCopy.ipd.receipt.notFound}</PrintBareMessage>;
  }
  if (receipt.status !== 'ok') {
    return <PrintBareMessage>{errorMessageFor(serverErrorCode(receipt))}</PrintBareMessage>;
  }
  const value = (code: string) => values.find((v) => v.key === code)?.text.trim() ?? '';
  const codes = clinicalSheetConfig.valueCodes;
  const paper = clinicalSheetConfig.fallbackPaperMm;
  return (
    <div className="print-bare" data-print-ready="true">
      <style>{`@page { size: ${paper.width}mm ${paper.height}mm; margin: ${clinicalSheetConfig.pageMarginMm}mm; }`}</style>
      <DepositReceiptSheet
        receipt={receipt.data}
        hospitalName={session.hospitalName?.trim() || staffCopy.brand}
        branchName={session.activeBranchName ?? ''}
        address={value(codes.address)}
        contact={value(codes.contact)}
      />
    </div>
  );
}
