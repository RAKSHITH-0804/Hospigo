import { Check } from 'lucide-react';
import Link from 'next/link';
import { AfterCashPrints } from '@/components/opd/after-cash-prints';
import { buttonVariants } from '@/components/ui/button';
import { factLine, whole } from '@/components/ui/facts';
import { PageHeader } from '@/components/ui/page-header';
import { PersonHeader } from '@/components/ui/person-header';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import type { VisitView } from '@/lib/opd/types';
import { ageDisplay, EMPTY_VALUE, genderLabel } from '@/lib/patients/format';
import { printPaths } from '@/lib/print/direct-print';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.afterCash;

/**
 * The New visit page after Take cash: the same address, now locked. The banner, the saved visit, the two prints
 * (each printed directly, plus Print all) and the three ways on. The page is drawn from the server's copy of the
 * visit, so a reload shows exactly this and never an empty form.
 */
export function VisitPaid({ visit }: { visit: VisitView }) {
  const token = visit.token?.label ?? '';
  const payments = visit.bill?.payments ?? [];
  const paid = payments.length
    ? payments.map((p) => `${p.paymentMode.name} ${formatPaise(p.amountPaise)}`).join(' + ')
    : copy.nothingPaid;
  const receipts = [...new Set(payments.map((p) => p.receiptNumber))].join(', ');
  const items = [
    {
      key: 'receipt',
      title: copy.feeReceipt,
      detail: copy.feeReceiptDetail,
      path: printPaths.feeReceipt(visit.id),
    },
    {
      key: 'label',
      title: copy.fileLabel,
      detail: copy.fileLabelDetail,
      path: printPaths.fileLabel(visit.patient.id),
    },
  ];
  const rows: Array<[string, string]> = [
    [copy.patient, visit.patient.name],
    [copy.uhid, visit.patient.uhid],
    [copy.visitType, visit.visitType === 'NEW' ? copy.visitTypeNew : copy.visitTypeFollowUp],
    ...(visit.receptionSymptoms?.trim()
      ? ([[copy.symptoms, visit.receptionSymptoms.trim()]] as Array<[string, string]>)
      : []),
    [copy.doctor, visit.doctor?.name ?? ''],
  ];
  const ageGender = [ageDisplay(visit.patient), genderLabel(visit.patient.gender)]
    .filter((part) => part !== EMPTY_VALUE)
    .join(' / ');
  const patientPath = `/app/patients/${encodeURIComponent(visit.patient.id)}`;
  return (
    <div className="section-stack content-container-inner opd-visit" data-testid="visit-paid">
      <PageHeader title={copy.title} icon="opd" />
      <PersonHeader
        id={visit.patient.id}
        name={visit.patient.name}
        line={factLine([visit.patient.uhid, ageGender].filter((part) => part !== '').map(whole))}
      />
      <div className="after-cash-banner" role="status">
        <span className="after-cash-banner-icon" aria-hidden="true">
          <Check className="size-5" />
        </span>
        <div>
          <p className="type-section-title">{payments.length ? copy.created : copy.createdFree}</p>
          <p className="type-small">
            {copy.inQueue
              .replace('{patient}', visit.patient.name)
              .replace('{doctor}', visit.doctor?.name ?? '')
              .replace('{token}', token)}
          </p>
        </div>
      </div>
      <div className="after-cash-layout">
        <section className="after-cash-card" aria-labelledby="after-cash-visit-title">
          <div>
            <h2 id="after-cash-visit-title" className="type-section-title">
              {copy.summaryTitle}
            </h2>
            <p className="type-small text-muted-foreground">{copy.summaryHint}</p>
          </div>
          <dl className="after-cash-summary">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            <div className="after-cash-token-row">
              <dt>{copy.token}</dt>
              <dd className="after-cash-token" data-testid="visit-paid-token">
                {token}
              </dd>
            </div>
            <div>
              <dt>{copy.fee}</dt>
              <dd>{formatPaise(visit.bill?.totalPaise ?? 0)}</dd>
            </div>
            <div>
              <dt>{copy.paid}</dt>
              <dd>{paid}</dd>
            </div>
            {receipts ? (
              <div>
                <dt>{copy.receiptNumber}</dt>
                <dd>{receipts}</dd>
              </div>
            ) : null}
          </dl>
        </section>
        <AfterCashPrints items={items} />
      </div>
      {/* the other ways on first, the usual next step at the right */}
      <div className="after-cash-nav opd-form-foot">
        <Link
          href={patientPath}
          className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
        >
          {copy.backToPatient}
        </Link>
        <Link
          href="/app/patients"
          className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
        >
          {copy.newVisit}
        </Link>
        <Link href="/app/opd" className={cn(buttonVariants(), 'touch-target')}>
          {copy.toQueue}
        </Link>
      </div>
    </div>
  );
}
