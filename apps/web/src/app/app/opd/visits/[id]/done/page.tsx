import type { Metadata } from 'next';
import Link from 'next/link';
import { AfterCashPrints } from '@/components/opd/after-cash-prints';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { apiVisitPath } from '@/lib/opd/server';
import type { VisitView } from '@/lib/opd/types';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { printPaths } from '@/lib/print/direct-print';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.afterCash;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * The screen after Take cash: the visit is made and paid, and every print the patient needs is on this one page (the
 * visit token, the fee receipt and the patient file label), each printed directly, with Print all.
 */
export default async function VisitDonePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('opd.visits.read');
  const { id } = await params;
  const visit = await fetchStaffOnServer<VisitView>(apiVisitPath(id));
  if (visit.status === 'notFound') {
    return <EmptyState title={copy.notFoundTitle} description={copy.notFoundDescription} />;
  }
  if (visit.status !== 'ok') {
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(visit))}</Alert>;
  }
  const v = visit.data;
  const token = v.token?.label ?? '';
  const paid = v.bill?.payments?.length
    ? v.bill.payments.map((p) => `${p.paymentMode.name} ${formatPaise(p.amountPaise)}`).join(' + ')
    : null;
  const items = [
    {
      key: 'token',
      title: copy.visitToken,
      detail: copy.tokenDetail.replace('{token}', token),
      path: printPaths.visitToken(v.id),
    },
    {
      key: 'receipt',
      title: copy.feeReceipt,
      detail: copy.feeReceiptDetail,
      path: printPaths.feeReceipt(v.id),
    },
    {
      key: 'label',
      title: copy.fileLabel,
      detail: copy.fileLabelDetail,
      path: printPaths.fileLabel(v.patient.id),
    },
  ];
  return (
    <div className="flex flex-col gap-[var(--space-4)] content-container-inner">
      <PageHeader title={copy.title} description={copy.lead} />
      <Alert tone="success">
        {paid ? copy.created : copy.createdFree}{' '}
        {copy.inQueue
          .replace('{patient}', v.patient.name)
          .replace('{doctor}', v.doctor.name)
          .replace('{token}', token)}
      </Alert>
      <div className="after-cash-layout">
        <AfterCashPrints items={items} />
        <section className="after-cash-card" aria-labelledby="after-cash-visit-title">
          <h2 id="after-cash-visit-title" className="type-section-title">
            {copy.summaryTitle}
          </h2>
          <dl className="after-cash-summary">
            <div>
              <dt>{copy.patient}</dt>
              <dd>{v.patient.name}</dd>
            </div>
            <div>
              <dt>{copy.uhid}</dt>
              <dd>{v.patient.uhid}</dd>
            </div>
            <div>
              <dt>{copy.doctor}</dt>
              <dd>{v.doctor.name}</dd>
            </div>
            <div>
              <dt>{copy.token}</dt>
              <dd>{token}</dd>
            </div>
            {paid ? (
              <div>
                <dt>{copy.paid}</dt>
                <dd>{paid}</dd>
              </div>
            ) : null}
          </dl>
        </section>
      </div>
      <div className="after-cash-nav">
        <Link href="/app/opd" className={cn(buttonVariants(), 'touch-target')}>
          {copy.toQueue}
        </Link>
        <Link
          href="/app/patients"
          className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
        >
          {copy.newVisit}
        </Link>
        <Link
          href={`/app/patients/${encodeURIComponent(v.patient.id)}`}
          className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
        >
          {copy.backToPatient}
        </Link>
      </div>
    </div>
  );
}
