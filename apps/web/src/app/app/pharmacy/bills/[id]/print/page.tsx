import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PrintPageNoMargin } from '@/components/print/hospital-print-header';
import { printLogoId } from '@/lib/pharmacy/print-brand';
import { BillSheet } from '@/components/pharmacy/bill-sheet';
import { PrintButton } from '@/components/patients/print-button';
import { AutoPrint } from '@/components/print/auto-print';
import { EmptyState } from '@/components/states/empty-state';
import { PaperPreview } from '@/components/pharmacy/paper-preview';
import { PageHeader } from '@/components/ui/page-header';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { pharmacyPrintConfig } from '@/config/pharmacy-print';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { billPrintHref } from '@/lib/pharmacy/billing-links';
import type { BillLayout, PrintData } from '@/lib/pharmacy/bills-types';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';

const copy = staffCopy.pharmacy.billing.bills;

export const metadata: Metadata = { title: copy.print.pageTitle };

const LAYOUTS: readonly BillLayout[] = ['BILL', 'TEXT'];
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The bill as a printed page (A4, A5 or plain text). The person who made the bill, or anyone who may read sales, may
 * print it; the API checks that again and writes every print to the audit log (a second print says DUPLICATE).
 */
export default async function BillPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireKind('HOSPITAL');
  const may = (code: string) => (session.permissions ?? []).includes(code);
  if (
    !may(PHARMACY_PERMISSION.salesRead) &&
    !may(PHARMACY_PERMISSION.salesWrite) &&
    !may(PHARMACY_PERMISSION.dispenseWrite)
  ) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const { id } = await params;
  const query = (await searchParams) ?? {};
  const wanted = typeof query.layout === 'string' ? query.layout : undefined;
  const layout = LAYOUTS.find((l) => l === wanted);
  const auto = query.auto === '1';
  if (!ID.test(id)) {
    return <EmptyState title={copy.print.notReady} description="" />;
  }
  const result = await fetchStaffOnServer<PrintData>(
    `/pharmacy/sales/${encodeURIComponent(id)}/print-data`,
    layout ? { layout } : undefined,
  );
  if (result.status === 'notFound') {
    return <EmptyState title={copy.print.notReady} description="" />;
  }
  if (result.status !== 'ok') {
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(result))}</Alert>;
  }
  const data = result.data;
  const logoId = await printLogoId();
  return (
    <div className="visit-receipt-print-root flex flex-col gap-[var(--space-4)]">
      <PrintPageNoMargin />
      {data.layout !== 'TEXT' ? <style>{pharmacyPrintConfig.billPageCss}</style> : null}
      <div className="no-print">
        <PageHeader
          title={copy.print.pageTitle}
          actions={
            <>
              <Link
                href={pharmacyTabHref('bills')}
                className={buttonVariants({ variant: 'outline' })}
              >
                {copy.print.back}
              </Link>
              <PrintButton label={copy.print.print} />
            </>
          }
        />
      </div>
      {auto ? <AutoPrint delayMs={pharmacyPrintConfig.autoPrintDelayMs} /> : null}
      <PaperPreview
        tools={
          <div className="flex flex-wrap items-center gap-[var(--space-2)]">
            <span className="type-label">{copy.print.layoutLabel}</span>
            {LAYOUTS.map((l) => (
              <Link
                key={l}
                href={`${billPrintHref(id)}?layout=${l}`}
                className={buttonVariants({
                  variant: l === data.layout ? 'default' : 'outline',
                  size: 'sm',
                })}
                aria-current={l === data.layout ? 'true' : undefined}
              >
                {l === 'TEXT' ? copy.detail.printText : copy.detail.printBill}
              </Link>
            ))}
          </div>
        }
      >
        <BillSheet
          data={data}
          logoId={logoId}
          hospitalName={session.hospitalName}
          branchName={session.activeBranchName}
        />
      </PaperPreview>
    </div>
  );
}
