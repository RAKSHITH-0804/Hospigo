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
import type { ReceiptView } from '@/lib/pharmacy/credit-types';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';

const copy = staffCopy.pharmacy.billing.credit.receipt;

export const metadata: Metadata = { title: copy.pageTitle };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * A dues receipt as a printed page. Whoever may take a dues payment or read sales may print it; the API checks the
 * branch and the permission again. The header is the business profile of the bill (never the hospital name).
 */
export default async function DuesReceiptPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireKind('HOSPITAL');
  const may = (code: string) => (session.permissions ?? []).includes(code);
  if (!may(PHARMACY_PERMISSION.creditSettle) && !may(PHARMACY_PERMISSION.salesRead)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const { id } = await params;
  if (!ID.test(id)) {
    return <EmptyState title={copy.notReady} description="" />;
  }
  const result = await fetchStaffOnServer<ReceiptView>(
    `/pharmacy/dues/receipts/${encodeURIComponent(id)}`,
  );
  if (result.status === 'notFound') {
    return <EmptyState title={copy.notReady} description="" />;
  }
  if (result.status !== 'ok') {
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(result))}</Alert>;
  }
  const r = result.data;
  const logoId = await printLogoId();
  return (
    <div className="visit-receipt-print-root flex flex-col gap-[var(--space-4)]">
      <PrintPageNoMargin />
      <div className="no-print">
        <PageHeader
          title={copy.pageTitle}
          actions={
            <>
              <Link
                href={pharmacyTabHref('dues')}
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
        <article className="pb-bill" data-layout="A5" data-testid="pb-receipt-sheet">
          <HospitalPrintHeader
            header={r.header}
            logoId={logoId}
            hospitalName={session.hospitalName}
            branchName={session.activeBranchName}
          />
          <h2 className="type-section-title" data-testid="pb-receipt-number">
            {copy.heading.replace('{number}', r.receiptNumber)}
          </h2>
          <dl className="pb-bill-meta">
            <div>
              <dt>{copy.date}</dt>
              <dd>{formatDateAndTime(r.createdAt)}</dd>
            </div>
            <div>
              <dt>{copy.from}</dt>
              <dd>{r.customer.name}</dd>
            </div>
            {r.customer.phone ? (
              <div>
                <dt>{copy.phone}</dt>
                <dd>{r.customer.phone}</dd>
              </div>
            ) : null}
          </dl>
          <table className="pb-bill-table">
            <thead>
              <tr>
                <th scope="col">{copy.bill}</th>
                <th scope="col">{copy.mode}</th>
                <th scope="col" className="pb-num">
                  {copy.amount}
                </th>
              </tr>
            </thead>
            <tbody>
              {r.payments.map((p, i) => (
                <tr key={i}>
                  <td data-label={copy.bill}>{p.saleNumber}</td>
                  <td data-label={copy.mode}>
                    {p.modeName}
                    {p.referenceNo ? ` (${p.referenceNo})` : ''}
                  </td>
                  <td className="pb-num" data-label={copy.amount}>
                    {formatPaise(p.amountPaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="pb-bill-totals">
            <div className="pb-bill-grand">
              <dt>{copy.total}</dt>
              <dd data-testid="pb-receipt-total">{formatPaise(r.totalPaise)}</dd>
            </div>
          </dl>
          {r.receivedByName ? (
            <p className="pb-bill-small">{copy.receivedBy.replace('{name}', r.receivedByName)}</p>
          ) : null}
        </article>
      </PaperPreview>
    </div>
  );
}
