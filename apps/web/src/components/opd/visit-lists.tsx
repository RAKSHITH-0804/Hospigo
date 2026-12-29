import { Alert } from '@/components/ui/alert';
import Link from 'next/link';
import { EmptyState } from '@/components/states/empty-state';
import { tokenText } from '@/lib/opd/token-label';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { RefundRequestAction } from '@/components/opd/refund-request-action';
import { ConsultationViewButton } from '@/components/opd/consultation-view';
import { SymptomsLine } from '@/components/opd/symptoms-line';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { visitTestsPath } from '@/lib/opd/tests-client';
import { printPaths } from '@/lib/print/direct-print';
import type {
  BillView,
  BillsTabData,
  PatientBillListItem,
  VisitsTabData,
  VisitView,
} from '@/lib/opd/types';
import { formatDateOnly } from '@/lib/patients/format';
import { fill } from '@/lib/opd/clinical-format';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.tabs;

const STATUS_LABEL: Record<VisitView['status'], string> = {
  AWAITING_PAYMENT: copy.statusAwaitingPayment,
  WAITING: copy.statusWaiting,
  IN_CONSULTATION: copy.statusInConsultation,
  COMPLETED: copy.statusCompleted,
  CANCELLED: copy.statusCancelled,
};

const STATUS_VARIANT: Record<VisitView['status'], BadgeVariant> = {
  AWAITING_PAYMENT: 'warning',
  WAITING: 'warning',
  IN_CONSULTATION: 'info',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};

const PAYMENT_LABEL: Record<BillView['paymentStatus'], string> = {
  PAID: staffCopy.opd.receipt.statusPaid,
  PART_PAID: staffCopy.opd.receipt.statusPartPaid,
  UNPAID: staffCopy.opd.receipt.statusUnpaid,
};

const PAYMENT_VARIANT: Record<BillView['paymentStatus'], BadgeVariant> = {
  PAID: 'success',
  PART_PAID: 'warning',
  UNPAID: 'danger',
};

function typeLabel(type: VisitView['visitType']): string {
  if (type === 'SCAN_ORDER') {
    return copy.typeScanOrder;
  }
  if (type === 'REPORT_REVIEW') {
    return copy.typeReportReview;
  }
  return type === 'NEW' ? copy.typeNew : copy.typeFollowUp;
}

/** Previous / next as plain links, so the lists stay server-rendered. */
export function Pager({
  hrefFor,
  data,
}: {
  hrefFor: (page: number) => string;
  data: { total: number; page: number; pageSize: number };
}) {
  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const pageText = copy.pageOf
    .replace('{page}', String(data.page))
    .replace('{totalPages}', String(totalPages));
  const totalText = copy.totalLabel.replace('{total}', String(data.total));
  const linkClass = cn(buttonVariants({ variant: 'outline' }), 'touch-target');
  return (
    <div className="flex flex-wrap items-center justify-between gap-[var(--space-3)]">
      <p className="type-small text-muted-foreground">
        {pageText}
        <span className="mx-[var(--space-2)]">·</span>
        {totalText}
      </p>
      <div className="flex gap-[var(--space-2)]">
        {data.page > 1 ? (
          <Link href={hrefFor(data.page - 1)} className={linkClass} rel="prev">
            {copy.previous}
          </Link>
        ) : null}
        {data.page < totalPages ? (
          <Link href={hrefFor(data.page + 1)} className={linkClass} rel="next">
            {copy.next}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function Unavailable({ tab }: { tab: VisitsTabData }) {
  if (tab.status === 'error') {
    return (
      <div className="flex flex-col gap-[var(--space-2)]">
        <p className="type-label-strong">{copy.loadErrorTitle}</p>
        <Alert tone="danger">{tab.message}</Alert>
      </div>
    );
  }
  return <EmptyState title={copy.noAccessTitle} description={copy.noAccessDescription} />;
}

/** The patient's visits in this branch (newest first). */
export function VisitsPanel({
  tab,
  hrefFor,
  canSeeReceipt,
  canRequestRefund = false,
  canSeeTests = false,
  canEditSymptoms = false,
  canSeeConsultation = false,
  patientId,
}: {
  tab: VisitsTabData;
  hrefFor: (page: number) => string;
  /** The receipt page needs the visit and its bill (billing.read). */
  canSeeReceipt: boolean;
  /** Reception may ask an Admin to cancel a waiting visit (opd.refunds.request). */
  canRequestRefund?: boolean;
  /** Reception may open the tests of a visit (opd.investigations.bill). */
  canSeeTests?: boolean;
  /** Reception may change the symptoms of a waiting visit (opd.visits.create). */
  canEditSymptoms?: boolean;
  /** The Consultation column (the read-only summary of a completed visit). */
  canSeeConsultation?: boolean;
  /** The patient whose visits these are (the summary is read through the patient). */
  patientId?: string;
}) {
  if (tab.status !== 'ok') {
    return <Unavailable tab={tab} />;
  }
  if (tab.data.items.length === 0) {
    return <EmptyState title={copy.visitsEmptyTitle} description={copy.visitsEmptyDescription} />;
  }
  const columns: DataTableColumn<VisitView>[] = [
    { id: 'date', header: copy.dateCaption, cell: (v) => formatDateOnly(v.visitDate) },
    { id: 'doctor', header: copy.doctorCaption, cell: (v) => v.doctor?.name ?? copy.walkIn },
    {
      id: 'type',
      header: copy.typeCaption,
      cell: (v) =>
        v.inpatientIpNumber
          ? fill(copy.typeInpatientOrder, { ip: v.inpatientIpNumber })
          : typeLabel(v.visitType),
    },
    {
      id: 'token',
      header: copy.tokenCaption,
      cell: (v) => (v.token ? tokenText(v.token.label, v.status) : '—'),
    },
    {
      id: 'status',
      header: copy.statusCaption,
      cell: (v) => <Badge variant={STATUS_VARIANT[v.status]}>{STATUS_LABEL[v.status]}</Badge>,
    },
    ...(canEditSymptoms || tab.data.items.some((v) => v.receptionSymptoms)
      ? [
          {
            id: 'symptoms',
            header: staffCopy.opd.symptoms.colSymptoms,
            cell: (v: VisitView) => (
              <SymptomsLine
                key={`${v.id}-${v.receptionSymptoms ?? ''}`}
                visitId={v.id}
                initial={v.receptionSymptoms ?? null}
                editable={canEditSymptoms && v.status === 'WAITING'}
              />
            ),
          } satisfies DataTableColumn<VisitView>,
        ]
      : []),
    ...(canSeeConsultation && patientId
      ? [
          {
            id: 'consultation',
            header: staffCopy.opd.consultationSummary.caption,
            cell: (v: VisitView) =>
              v.status === 'COMPLETED' && v.visitType !== 'SCAN_ORDER' ? (
                <ConsultationViewButton
                  patientId={patientId}
                  visitId={v.id}
                  visitDate={v.visitDate}
                />
              ) : (
                '—'
              ),
          } satisfies DataTableColumn<VisitView>,
        ]
      : []),
    ...(canSeeReceipt
      ? [
          {
            id: 'receipt',
            header: copy.receiptLink,
            cell: (v: VisitView) => (
              <DirectPrintButton path={printPaths.feeReceipt(v.id)} label={copy.receiptLink} />
            ),
          } satisfies DataTableColumn<VisitView>,
        ]
      : []),
    ...(canRequestRefund || canSeeTests
      ? [
          {
            id: 'actions',
            header: '',
            cell: (v: VisitView) => (
              <div className="flex flex-col items-start gap-[var(--space-2)]">
                {canSeeTests && (v.status === 'IN_CONSULTATION' || v.status === 'COMPLETED') ? (
                  <Link
                    href={visitTestsPath(v.id)}
                    className={cn(
                      buttonVariants({ variant: 'outline', size: 'sm' }),
                      'touch-target',
                    )}
                  >
                    {staffCopy.opd.tests.refund.testsLink}
                  </Link>
                ) : null}
                {canRequestRefund && v.status === 'WAITING' && v.bill ? (
                  <RefundRequestAction
                    kind="CANCEL"
                    billId={v.bill.id}
                    visitId={v.id}
                    billNumber={v.bill.billNumber}
                    refundablePaise={Math.max(v.bill.paidPaise - v.bill.refundedPaise, 0)}
                  />
                ) : null}
              </div>
            ),
          } satisfies DataTableColumn<VisitView>,
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <DataTable
        columns={columns}
        rows={tab.data.items}
        ariaLabel={copy.listAria}
        stacksBelow="tight"
      />
      <Pager hrefFor={hrefFor} data={tab.data} />
    </div>
  );
}

function billTypeLabel(type: PatientBillListItem['billType']): string {
  return type === 'INVESTIGATION' ? copy.typeInvestigation : copy.typeConsultation;
}

function billPrintPath(bill: PatientBillListItem): string {
  return bill.billType === 'INVESTIGATION'
    ? printPaths.testsReceipt(bill.visitId, bill.id)
    : printPaths.feeReceipt(bill.visitId);
}

function BillsUnavailable({ tab }: { tab: BillsTabData }) {
  if (tab.status === 'error') {
    return (
      <div className="flex flex-col gap-[var(--space-2)]">
        <p className="type-label-strong">{copy.billsLoadErrorTitle}</p>
        <Alert tone="danger">{tab.message}</Alert>
      </div>
    );
  }
  return <EmptyState title={copy.noAccessTitle} description={copy.billsNoAccessDescription} />;
}

/** All bills of the patient (consultation and tests). Needs opd.billing.read. */
export function BillsPanel({
  tab,
  hrefFor,
  canReadBills,
  canRequestRefund = false,
}: {
  tab: BillsTabData;
  hrefFor: (page: number) => string;
  canReadBills: boolean;
  /** Reception may ask an Admin for a refund of the consultation fee (opd.refunds.request). */
  canRequestRefund?: boolean;
}) {
  if (!canReadBills) {
    return <EmptyState title={copy.noAccessTitle} description={copy.billsNoAccessDescription} />;
  }
  if (tab.status !== 'ok') {
    return <BillsUnavailable tab={tab} />;
  }
  if (tab.data.items.length === 0) {
    return <EmptyState title={copy.billsEmptyTitle} description={copy.billsEmptyDescription} />;
  }
  const columns: DataTableColumn<PatientBillListItem>[] = [
    { id: 'type', header: copy.typeCaption, cell: (b) => billTypeLabel(b.billType) },
    {
      id: 'date',
      header: copy.dateCaption,
      cell: (b) => formatDateOnly(b.billDate.slice(0, 10)),
    },
    {
      id: 'amount',
      labelOnPhone: true,
      header: copy.amountCaption,
      cell: (b) => formatPaise(b.totalPaise),
    },
    {
      id: 'status',
      header: copy.statusCaption,
      cell: (b) => (
        <div className="flex flex-wrap items-center gap-[var(--space-1)]">
          <Badge variant={PAYMENT_VARIANT[b.paymentStatus]}>{PAYMENT_LABEL[b.paymentStatus]}</Badge>
          {b.refundedPaise > 0 ? (
            <Badge variant="info">
              {b.refundedPaise >= b.paidPaise
                ? copy.refundedFull
                : copy.refundedPart.replace('{amount}', formatPaise(b.refundedPaise))}
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      id: 'print',
      header: copy.printBill,
      cell: (b) => <DirectPrintButton path={billPrintPath(b)} label={copy.printBill} />,
    },
    ...(canRequestRefund
      ? [
          {
            id: 'refund',
            header: '',
            // Only consultation bills before the consultation starts.
            cell: (b: PatientBillListItem) =>
              b.billType === 'CONSULTATION' &&
              b.visitStatus === 'WAITING' &&
              b.paidPaise - b.refundedPaise > 0 ? (
                <RefundRequestAction
                  kind="REFUND"
                  billId={b.id}
                  visitId={b.visitId}
                  billNumber={b.billNumber}
                  refundablePaise={b.paidPaise - b.refundedPaise}
                />
              ) : null,
          } satisfies DataTableColumn<PatientBillListItem>,
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <DataTable
        columns={columns}
        rows={tab.data.items}
        ariaLabel={copy.billsListAria}
        stacksBelow="tight"
      />
      <Pager hrefFor={hrefFor} data={tab.data} />
    </div>
  );
}
