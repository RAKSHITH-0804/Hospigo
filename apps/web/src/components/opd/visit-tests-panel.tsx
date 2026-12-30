import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { RefundRequestAction } from '@/components/opd/refund-request-action';
import { EmptyState } from '@/components/states/empty-state';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { whole } from '@/components/ui/facts';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { PersonHeader } from '@/components/ui/person-header';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { statusKind } from '@/lib/opd/tests-draft';
import { orderStatusText } from '@/lib/opd/tests-labels';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { printPaths } from '@/lib/print/direct-print';
import type { OrderView, VisitTestsResponse } from '@/lib/opd/tests-types';
import type { BillView, VisitView } from '@/lib/opd/types';
import { formatDateOnly } from '@/lib/patients/format';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.tests.visit;

/** The tests of one visit and their bills (with the receipt and, for reception, a refund request). */
export function VisitTestsPanel({
  visit,
  tests,
  canRequestRefund,
}: {
  visit: Pick<VisitView, 'id' | 'patient'>;
  tests: VisitTestsResponse;
  canRequestRefund: boolean;
}) {
  const patientPath = `/app/patients/${encodeURIComponent(visit.patient.id)}`;
  const orderColumns: DataTableColumn<OrderView>[] = [
    { id: 'test', header: copy.colTest, cell: (o) => o.name },
    {
      id: 'status',
      header: copy.colStatus,
      cell: (o) => (
        <Badge variant={statusKind(o.status) === 'ordered' ? 'info' : 'neutral'}>
          {orderStatusText(o.status, o.notTakenReason)}
        </Badge>
      ),
    },
    { id: 'bill', header: copy.colBill, cell: (o) => o.billNumber ?? '—' },
  ];
  const bills = tests.bills ?? [];
  const billColumns: DataTableColumn<BillView>[] = [
    { id: 'bill', header: copy.colBill, cell: (b) => b.billNumber },
    { id: 'date', header: copy.colDate, cell: (b) => formatDateOnly(b.billDate) },
    {
      id: 'total',
      labelOnPhone: true,
      header: copy.colTotal,
      cell: (b) => formatPaise(b.totalPaise),
    },
    {
      id: 'refunded',
      labelOnPhone: true,
      header: copy.colRefunded,
      cell: (b) => formatPaise(b.refundedPaise),
    },
    {
      id: 'receipt',
      header: copy.print,
      cell: (b) => (
        <DirectPrintButton path={printPaths.testsReceipt(visit.id, b.id)} label={copy.print} icon />
      ),
    },
    ...(canRequestRefund
      ? [
          {
            id: 'refund',
            header: '',
            cell: (b: BillView) =>
              b.paidPaise - b.refundedPaise > 0 ? (
                <RefundRequestAction
                  kind="REFUND"
                  billId={b.id}
                  visitId={visit.id}
                  billNumber={b.billNumber}
                  refundablePaise={b.paidPaise - b.refundedPaise}
                />
              ) : null,
          } satisfies DataTableColumn<BillView>,
        ]
      : []),
  ];

  return (
    <div className="section-stack content-container-inner opd-visit">
      <PageHeader
        title={copy.title}
        actions={
          <Link
            href={patientPath}
            className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
          >
            <ArrowLeft aria-hidden="true" className="size-[var(--size-icon-menu)]" />
            {staffCopy.opd.afterCash.backToPatient}
          </Link>
        }
      />
      <PersonHeader
        id={visit.patient.id}
        name={visit.patient.name}
        line={whole(visit.patient.uhid)}
      />
      <Panel title={copy.ordersHeading} table>
        {tests.orders.length === 0 ? (
          <EmptyState title={copy.noOrders} compact />
        ) : (
          <DataTable
            columns={orderColumns}
            rows={tests.orders}
            ariaLabel={copy.ordersHeading}
            stacksBelow="tight"
            stackOnPhone
          />
        )}
      </Panel>
      {tests.bills !== undefined ? (
        <Panel title={copy.billsHeading} table>
          {bills.length === 0 ? (
            <EmptyState title={copy.noBills} compact />
          ) : (
            <DataTable
              columns={billColumns}
              rows={bills}
              ariaLabel={copy.billsHeading}
              stacksBelow="tight"
              stackOnPhone
            />
          )}
        </Panel>
      ) : null}
    </div>
  );
}
