'use client';

import { useEffect, useRef, useState } from 'react';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { formatPaise } from '@/config/money';
import { staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { formatDate } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';
import { printPaths } from '@/lib/print/direct-print';
import { listBills } from '@/lib/radiology/client';
import type { RadiologyBillRow, RadiologyBillsResponse } from '@/lib/radiology/types';

const copy = staffCopy.radiology.bills;
const status = staffCopy.radiology.studyStatus;
const paging = staffCopy.pagination;

/**
 * Radiology, Scan bills: the bills of scans at this branch, newest first, searchable and paged. The receipt is printed
 * straight from a hidden frame. A bill whose scan is done shows "Scan is done, refund not allowed" (the database refuses
 * the refund too). No totals here: the day's totals are for the people who may see them (Reports).
 */
export function RadiologyBills({
  initial,
  initialErrorCode,
}: {
  initial: RadiologyBillsResponse | null;
  initialErrorCode: string | null;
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
        void listBills({ q: q.trim(), page }).then((result) => {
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
    return <ErrorState message={error ?? copy.loadError} onRetry={() => setTick((n) => n + 1)} />;
  }
  const totalPages = Math.max(Math.ceil(data.total / data.pageSize), 1);

  const columns: DataTableColumn<RadiologyBillRow>[] = [
    { id: 'bill', header: copy.columns.bill, nowrap: true, cell: (b) => b.billNumber },
    {
      id: 'date',
      header: copy.columns.date,
      hideOnPhone: true,
      nowrap: true,
      cell: (b) => formatDate(b.createdAt),
    },
    {
      id: 'patient',
      header: copy.columns.patient,
      cell: (b) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{b.patient.name}</span>
          <span className="type-small text-muted-foreground">{b.patient.uhid}</span>
        </div>
      ),
    },
    {
      id: 'scans',
      header: copy.columns.scans,
      cell: (b) => (
        <ul className="flex flex-col">
          {b.scans.map((s) => (
            <li key={s.id} className="type-label">
              {s.name}{' '}
              <span className="type-small text-muted-foreground">
                · {status[s.status] ?? s.status}
              </span>
            </li>
          ))}
        </ul>
      ),
    },
    {
      id: 'total',
      header: copy.columns.total,
      nowrap: true,
      cell: (b) => (
        <div className="flex flex-col">
          <span>{formatPaise(b.totalPaise)}</span>
          {b.refundedPaise > 0 ? (
            <span className="type-small text-muted-foreground">
              {fill(copy.refunded, { amount: formatPaise(b.refundedPaise) })}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'actions',
      header: copy.columns.actions,
      cell: (b) => (
        <div className="flex flex-col items-start gap-[var(--space-1)]">
          <DirectPrintButton
            path={printPaths.radiologyReceipt(b.id)}
            label={copy.print}
            variant="outline"
          />
          {b.refundBlocked ? <Badge variant="warning">{copy.refundBlocked}</Badge> : null}
        </div>
      ),
    },
  ];

  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} description={copy.description} />
      <SearchBox
        label={copy.searchLabel}
        placeholder={copy.searchPlaceholder}
        value={q}
        maxLength={60}
        onChange={(event) => {
          setQ(event.target.value);
          setPage(1);
        }}
      />
      {error ? (
        <Alert tone="danger">
          {error}{' '}
          <Button type="button" variant="outline" size="sm" onClick={() => setTick((n) => n + 1)}>
            {copy.retry}
          </Button>
        </Alert>
      ) : null}
      {data.items.length === 0 ? (
        <p className="type-label text-muted-foreground">{q ? copy.empty : copy.emptyAll}</p>
      ) : (
        <div aria-busy={loading || undefined}>
          <DataTable<RadiologyBillRow>
            ariaLabel={copy.title}
            columns={columns}
            rows={data.items}
            stackOnPhone
          />
        </div>
      )}
      <Pagination
        page={data.page}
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
  );
}
