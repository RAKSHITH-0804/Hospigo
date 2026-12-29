'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RefundRequestAction } from '@/components/opd/refund-request-action';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { ErrorState } from '@/components/states/error-state';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { Panel } from '@/components/ui/panel';
import { TwoLine } from '@/components/ui/two-line';
import { SearchBox } from '@/components/ui/search-box';
import { formatPaise } from '@/config/money';
import { staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';
import { printPaths } from '@/lib/print/direct-print';
import { listReceipts } from '@/lib/radiology/client';
import type { ReceiptRow, ReceiptsResponse } from '@/lib/radiology/types';
import { useDeepLink } from '@/lib/search/use-deep-link';

const copy = staffCopy.investigations.receipts;
const paging = staffCopy.pagination;

/**
 * Investigations, Receipts: the bills of lab tests and scans (one bill, one receipt each), searched by bill number,
 * receipt number, UHID or name. Print the receipt again; ask for a refund (an administrator decides in
 * Billing, Refunds and approvals). A bill with a finished scan says why no refund can be asked. The API checks every call again.
 */
export function ReceiptsList({
  tabs,
  initial,
  initialErrorCode,
  canRefund,
  panel,
}: {
  /** The sections of the page, drawn under its heading. */
  tabs?: ReactNode;
  initial: ReceiptsResponse | null;
  initialErrorCode: string | null;
  canRefund: boolean;
  /** A list inside another page (Billing, Bills): a panel with the search at its head. */
  panel?: boolean;
}) {
  const [data, setData] = useState(initial);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  );
  const [tick, setTick] = useState(0);
  const first = useRef(true);
  // a bill chosen in the top bar search: the list shows it
  useDeepLink('find', (billNumber) => {
    setQ(billNumber);
    setPage(1);
  });

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let live = true;
    const timer = setTimeout(
      () => {
        setLoading(true);
        setError(null);
        void listReceipts({ q: q.trim(), page }).then((result) => {
          if (!live) {
            return;
          }
          setLoading(false);
          if (result.ok) {
            setData(result.data);
          } else {
            setError(errorMessageFor(result.code));
          }
        });
      },
      q ? staffScreenConfig.searchDebounceMs : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, page, tick]);

  if (!data) {
    // the heading and the section tabs stay, so a failed load never traps the person on this section
    return (
      <div className="section-stack content-container-inner">
        <PageHeader title={copy.title} description={copy.description} />
        {tabs}
        <ErrorState message={error ?? copy.loadError} onRetry={() => setTick((n) => n + 1)} />
      </div>
    );
  }
  const totalPages = Math.max(Math.ceil(data.total / data.pageSize), 1);

  const columns: DataTableColumn<ReceiptRow>[] = [
    {
      id: 'date',
      header: copy.columns.date,
      cell: (r) => (
        <span className="type-label billing-nowrap">{formatDateAndTime(r.createdAt)}</span>
      ),
    },
    {
      // one column for both numbers: the receipt number shows under the bill number only when it differs
      id: 'bill',
      header: copy.columns.bill,
      cell: (r) => {
        const receipts = r.receiptNumbers.join(', ');
        return (
          <div className="flex flex-col">
            <span>{r.billNumber}</span>
            {receipts && receipts !== r.billNumber ? (
              <span className="type-small text-muted-foreground">
                {copy.columns.receipt} {receipts}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      id: 'patient',
      header: copy.columns.patient,
      cell: (r) => (
        <span className="billing-nowrap">
          <TwoLine primary={r.patient.name} secondary={r.patient.uhid} />
        </span>
      ),
    },
    {
      id: 'doctor',
      header: copy.columns.doctor,
      cell: (r) => (
        <span className="billing-nowrap">
          {r.doctorName ?? staffCopy.investigations.scanOrder.walkIn}
        </span>
      ),
      hideOnPhone: true,
      nowrap: true,
    },
    {
      id: 'items',
      header: copy.columns.items,
      cell: (r) => (
        <span className="type-label flex items-center gap-x-[var(--space-2)]">
          <span className="min-w-0">{r.items.join(', ')}</span>
          {r.scans.length > 0 ? (
            <span className="shrink-0 whitespace-nowrap">
              <Badge variant="info">{staffCopy.investigations.scanTag}</Badge>
            </span>
          ) : null}
        </span>
      ),
      hideOnPhone: true,
    },
    {
      id: 'amount',
      labelOnPhone: true,
      header: copy.columns.amount,
      cell: (r) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{formatPaise(r.paidPaise)}</span>
          {r.refundedPaise > 0 ? (
            <span className="type-small text-muted-foreground">
              {fill(copy.refunded, { amount: formatPaise(r.refundedPaise) })}
            </span>
          ) : null}
          {r.refundBlocked ? (
            // the short words take no extra line in the row; the whole reason is the tip and is read out
            <span
              className="type-small text-muted-foreground billing-nowrap"
              title={staffCopy.radiology.refundBlocked}
            >
              <span aria-hidden="true">{copy.refundBlockedShort}</span>
              <span className="sr-only">{staffCopy.radiology.refundBlocked}</span>
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'actions',
      header: copy.columns.actions,
      cell: (r) => {
        const refundable = r.paidPaise - r.refundedPaise;
        return (
          <div className="flex flex-wrap items-center gap-[var(--space-2)]">
            <DirectPrintButton path={printPaths.investigationReceipt(r.id)} label={copy.print} />
            {canRefund && refundable > 0 && !r.refundBlocked ? (
              <RefundRequestAction
                kind="REFUND"
                visitId={r.visitId}
                billId={r.id}
                billNumber={r.billNumber}
                refundablePaise={refundable}
                onSent={() => setTick((n) => n + 1)}
              />
            ) : null}
          </div>
        );
      },
    },
  ];

  const search = (
    <SearchBox
      className={panel ? 'billing-panel-search' : undefined}
      label={copy.searchLabel}
      placeholder={copy.searchPlaceholder}
      value={q}
      maxLength={60}
      onChange={(event) => {
        setQ(event.target.value);
        setPage(1);
      }}
    />
  );
  const listing = (
    <>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {data.items.length === 0 ? (
        <EmptyState title={q ? copy.empty : copy.emptyAll} />
      ) : (
        <div aria-busy={loading}>
          <DataTable<ReceiptRow>
            columns={columns}
            rows={data.items}
            ariaLabel={copy.title}
            stacksBelow="medium"
            stackOnPhone
          />
          <Pagination
            className="pt-[var(--space-3)]"
            page={page}
            totalPages={totalPages}
            total={data.total}
            previousLabel={paging.previous}
            nextLabel={paging.next}
            pageOfLabel={paging.pageOf}
            totalLabel={paging.total}
            onPrevious={() => setPage((p) => Math.max(p - 1, 1))}
            onNext={() => setPage((p) => Math.min(p + 1, totalPages))}
          />
        </div>
      )}
    </>
  );

  if (panel) {
    return (
      <Panel
        table
        title={copy.title}
        hint={copy.description}
        className="billing-list"
        action={search}
      >
        {listing}
      </Panel>
    );
  }
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} description={copy.description} />
      {tabs}
      <Panel table title={copy.title} className="rad-list" action={search}>
        {listing}
      </Panel>
    </div>
  );
}
