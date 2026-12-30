import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { HospitalPrintHeader, PrintPageNoMargin } from '@/components/print/hospital-print-header';
import { printLogoId } from '@/lib/pharmacy/print-brand';
import { PrintButton } from '@/components/patients/print-button';
import { EmptyState } from '@/components/states/empty-state';
import { PaperPreview } from '@/components/pharmacy/paper-preview';
import { PageHeader } from '@/components/ui/page-header';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { formatPaise } from '@/config/money';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { formatDateAndTime } from '@/lib/format-datetime';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { gstText, unitText } from '@/lib/pharmacy/billing-format';
import type { CreditNotePrint } from '@/lib/pharmacy/returns-types';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';

const copy = staffCopy.pharmacy.billing.returns.print;
const page = staffCopy.pharmacy.billing.returns.page;

export const metadata: Metadata = { title: copy.pageTitle };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The credit note of a return as a printed page. The API checks who may open it (the maker, or sales.read). */
export default async function CreditNotePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireKind('HOSPITAL');
  const may = (code: string) => (session.permissions ?? []).includes(code);
  if (!may(PHARMACY_PERMISSION.returnsCreate) && !may(PHARMACY_PERMISSION.salesRead)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const { id } = await params;
  if (!ID.test(id)) {
    return <EmptyState title={copy.notReady} description="" />;
  }
  const result = await fetchStaffOnServer<CreditNotePrint>(
    `/pharmacy/returns/${encodeURIComponent(id)}/print-data`,
  );
  if (result.status === 'notFound') {
    return <EmptyState title={copy.notReady} description="" />;
  }
  if (result.status !== 'ok') {
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(result))}</Alert>;
  }
  const r = result.data;
  const logoId = await printLogoId();
  const hasRefund = r.refundPaise > 0;
  const what = (d: string) =>
    d === 'RESTOCK' ? page.restock : d === 'DAMAGED' ? page.damaged : page.expiredAuto;
  return (
    <div className="visit-receipt-print-root flex flex-col gap-[var(--space-4)]">
      <PrintPageNoMargin />
      <div className="no-print">
        <PageHeader
          title={copy.pageTitle}
          actions={
            <>
              <Link
                href={pharmacyTabHref('returns')}
                className={buttonVariants({ variant: 'outline' })}
              >
                {copy.back}
              </Link>
              <PrintButton label={copy.print} />
            </>
          }
        />
      </div>
      <PaperPreview>
        <article className="pb-bill" data-layout="A5" data-testid="pb-credit-note-sheet">
          <HospitalPrintHeader
            header={r.header}
            logoId={logoId}
            hospitalName={session.hospitalName}
            branchName={session.activeBranchName}
          />
          <h2 className="type-section-title" data-testid="pb-credit-note-number">
            {copy.heading.replace('{number}', r.creditNoteNumber)}
          </h2>
          <dl className="pb-bill-meta">
            <div>
              <dt>{copy.bill}</dt>
              <dd>{r.saleNumber}</dd>
            </div>
            <div>
              <dt>{copy.date}</dt>
              <dd>{formatDateAndTime(r.createdAt)}</dd>
            </div>
            {r.customerName ? (
              <div>
                <dt>{copy.customer}</dt>
                <dd>{r.customerName}</dd>
              </div>
            ) : null}
            <div>
              <dt>{copy.reason}</dt>
              <dd>{r.reason}</dd>
            </div>
          </dl>
          <table className="pb-bill-table">
            <thead>
              <tr>
                <th scope="col">{copy.columns.medicine}</th>
                <th scope="col">{copy.columns.batch}</th>
                <th scope="col">{copy.columns.qty}</th>
                <th scope="col" className="pb-num">
                  {copy.columns.gst}
                </th>
                <th scope="col" className="pb-num">
                  {copy.columns.amount}
                </th>
                <th scope="col">{copy.columns.what}</th>
              </tr>
            </thead>
            <tbody>
              {r.lines.map((l) => (
                <tr key={l.lineNo}>
                  <td data-label={copy.columns.medicine} data-name>
                    {l.medicineName}
                  </td>
                  <td data-label={copy.columns.batch}>{l.batchNumber}</td>
                  <td data-label={copy.columns.qty}>{unitText(l.unit, l.quantity)}</td>
                  <td className="pb-num" data-label={copy.columns.gst}>
                    {l.gstRateBp === null ? '' : gstText(l.gstRateBp)}
                  </td>
                  <td className="pb-num" data-label={copy.columns.amount}>
                    {formatPaise(l.amountPaise)}
                  </td>
                  <td data-label={copy.columns.what}>{what(l.disposition)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="pb-bill-totals">
            <div>
              <dt>{copy.taxable}</dt>
              <dd>{formatPaise(r.taxablePaise)}</dd>
            </div>
            <div>
              <dt>{copy.gst}</dt>
              <dd>{formatPaise(r.gstPaise)}</dd>
            </div>
            <div className="pb-bill-grand">
              <dt>{copy.total}</dt>
              <dd data-testid="pb-credit-note-total">{formatPaise(r.totalPaise)}</dd>
            </div>
            {hasRefund ? (
              <div>
                <dt>{copy.refunded}</dt>
                <dd>{formatPaise(r.refundPaise)}</dd>
              </div>
            ) : null}
            {r.dueReductionPaise !== 0 ? (
              <div>
                <dt>{copy.lowered}</dt>
                <dd>{formatPaise(r.dueReductionPaise)}</dd>
              </div>
            ) : null}
          </dl>
          {r.footerText ? <p className="pb-bill-footer">{r.footerText}</p> : null}
          {r.createdByName ? (
            <p className="pb-bill-small">{copy.madeBy.replace('{name}', r.createdByName)}</p>
          ) : null}
        </article>
      </PaperPreview>
    </div>
  );
}
