import type { Metadata } from 'next';
import { MoneyStatementSheet } from '@/components/ipd/money-statement';
import { PrintBareMessage } from '@/components/print/print-bare';
import { clinicalSheetConfig } from '@/config/print';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { requireModule } from '@/lib/auth/module-guard';
import { IPD_API, type AccountView, type AdmissionFile } from '@/lib/ipd/types';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { fetchPrintValues } from '@/lib/print/server';
import { hospitalTerms } from '@/lib/terminology/server';
import { enterTerms } from '@/lib/terminology/terms-server';

export const metadata: Metadata = { title: staffCopy.ipd.statement.title };

/**
 * The deposit and refund statement of one admission (A5) as a bare printable document for the hidden
 * print frame. It needs both the right to see the charges and to collect deposits.
 */
export default async function MoneyStatementPage({ params }: { params: Promise<{ id: string }> }) {
  await requireModule('IPD');
  await requirePermission('ipd.charges.read');
  const session = await requirePermission('ipd.deposits.collect');
  enterTerms(await hospitalTerms(session.id));
  const { id } = await params;
  const admission = `${IPD_API.admissions}/${encodeURIComponent(id)}`;
  const [file, account, values] = await Promise.all([
    fetchStaffOnServer<AdmissionFile>(admission),
    fetchStaffOnServer<AccountView>(`${admission}/account`),
    fetchPrintValues(),
  ]);
  if (file.status === 'notFound' || account.status === 'notFound') {
    return <PrintBareMessage>{staffCopy.ipd.statement.notFound}</PrintBareMessage>;
  }
  if (file.status !== 'ok') {
    return <PrintBareMessage>{errorMessageFor(serverErrorCode(file))}</PrintBareMessage>;
  }
  if (account.status !== 'ok') {
    return <PrintBareMessage>{errorMessageFor(serverErrorCode(account))}</PrintBareMessage>;
  }
  const value = (code: string) => values.find((v) => v.key === code)?.text.trim() ?? '';
  const codes = clinicalSheetConfig.valueCodes;
  const paper = clinicalSheetConfig.fallbackPaperMm;
  return (
    <div className="print-bare" data-print-ready="true">
      <style>{`@page { size: ${paper.width}mm ${paper.height}mm; margin: ${clinicalSheetConfig.pageMarginMm}mm; }`}</style>
      <MoneyStatementSheet
        file={file.data}
        account={account.data}
        hospitalName={session.hospitalName?.trim() || staffCopy.brand}
        branchName={session.activeBranchName ?? ''}
        address={value(codes.address)}
        contact={value(codes.contact)}
      />
    </div>
  );
}
