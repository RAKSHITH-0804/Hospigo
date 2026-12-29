'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { billingGet } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import type { Paged } from '@/lib/pharmacy/billing-types';
import type { ReturnRow } from '@/lib/pharmacy/returns-types';

const copy = staffCopy.pharmacy.billing.returns.list;
const paging = staffCopy.pagination;

/** The Returns tab: the credit notes of the branch, with a link to print each. */
export function ReturnsScreen({
  initial,
  title = copy.title,
}: {
  initial: Paged<ReturnRow> | null;
  /** The panel heading where the list is one section of another page. */
  title?: string;
}) {
  const [data, setData] = useState<Paged<ReturnRow> | null>(initial);
  const [error, setError] = useState<string | null>(initial ? null : copy.loadError);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const first = useRef(true);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const res = await billingGet<Paged<ReturnRow>>(
        'returns',
        { q: q.trim() || undefined, page },
        signal,
      );
      if (signal?.aborted) return;
      if (!res.ok) {
        setError(billingErrorMessage(res));
        return;
      }
      setError(null);
      setData(res.data);
    },
    [q, page],
  );
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (initial) return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => void load(controller.signal), q ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, initial, q]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const columns: DataTableColumn<ReturnRow>[] = [
    {
      id: 'number',
      header: copy.columns.number,
      cell: (r) => <span className="font-medium">{r.creditNoteNumber}</span>,
    },
    { id: 'bill', header: copy.columns.bill, hideOnPhone: true, cell: (r) => r.saleNumber ?? '' },
    { id: 'date', header: copy.columns.date, cell: (r) => formatDateAndTime(r.createdAt) },
    { id: 'reason', header: copy.columns.reason, hideOnPhone: true, cell: (r) => r.reason },
    {
      id: 'total',
      align: 'end',
      header: copy.columns.total,
      cell: (r) => formatPaise(r.totalPaise),
    },
    {
      id: 'refund',
      align: 'end',
      header: copy.columns.refund,
      hideOnPhone: true,
      cell: (r) => formatPaise(r.refundPaise),
    },
    {
      id: 'print',
      header: '',
      cell: (r) => (
        <Link
          href={`/app/pharmacy/returns/${r.id}/print`}
          target="_blank"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
          data-slot="button"
          data-testid="pb-credit-note-print"
        >
          {copy.print}
        </Link>
      ),
    },
  ];

  return (
    <section className="ph-panel-body" aria-labelledby="pb-returns-title" data-testid="pb-returns">
      <div className="ui-panel-head" title={copy.hint}>
        <CardHeading id="pb-returns-title" className="ui-panel-title">
          {title}
        </CardHeading>
        <p className="sr-only">{copy.hint}</p>
        <div className="ph-tools">
          <SearchBox
            label={copy.search}
            placeholder={copy.search}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {data && data.items.length === 0 ? (
        <p className="type-small text-muted-foreground">{copy.empty}</p>
      ) : data ? (
        <DataTable columns={columns} rows={data.items} ariaLabel={copy.title} stackOnPhone />
      ) : null}
      <Pagination
        page={page}
        totalPages={totalPages}
        total={data?.total ?? 0}
        previousLabel={paging.previous}
        nextLabel={paging.next}
        pageOfLabel={paging.pageOf}
        totalLabel={paging.total}
        onPrevious={() => setPage((p) => Math.max(1, p - 1))}
        onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
      />
    </section>
  );
}
