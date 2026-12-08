'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Pagination } from '@/components/ui/pagination';
import { staffCopy } from '@/config/staff-copy';
import { formatDate } from '@/lib/format-datetime';
import { billingGet } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import type { LowStockRow, NearExpiryRow, Paged } from '@/lib/pharmacy/billing-types';
import { oneIfOne } from '@/lib/pharmacy/plural';

const lists = staffCopy.pharmacy.billing.lists;
const paging = staffCopy.pagination;

type Answer<T> = Paged<T> & { soonDays?: number };

/** One paged alert list read from the API (a page at a time, loaded after the first paint). */
function useAlertList<T extends { id: string }>(path: string) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Answer<T> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void billingGet<Answer<T>>(path, { page }, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        setError(billingErrorMessage(res));
        return;
      }
      setError(null);
      setData(res.data);
    });
    return () => controller.abort();
  }, [path, page]);
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return { page, setPage, data, error, totalPages };
}

function Footer({
  page,
  setPage,
  totalPages,
  total,
}: {
  page: number;
  setPage: (fn: (p: number) => number) => void;
  totalPages: number;
  total: number;
}) {
  return (
    <Pagination
      page={page}
      totalPages={totalPages}
      total={total}
      previousLabel={paging.previous}
      nextLabel={paging.next}
      pageOfLabel={paging.pageOf}
      totalLabel={paging.total}
      onPrevious={() => setPage((p) => Math.max(1, p - 1))}
      onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
    />
  );
}

function LowStock() {
  const c = lists.low;
  const { page, setPage, data, error, totalPages } = useAlertList<LowStockRow>('alerts/low-stock');
  const columns: DataTableColumn<LowStockRow>[] = [
    { id: 'name', header: c.name, cell: (r) => r.name },
    { id: 'level', header: c.level, cell: (r) => String(r.reorderLevel) },
    {
      id: 'onhand',
      header: c.onHand,
      cell: (r) => (
        <Badge variant={r.sellableUnits === 0 ? 'navy' : 'info'}>{String(r.sellableUnits)}</Badge>
      ),
    },
  ];
  return (
    <section className="section-stack" aria-labelledby="pb-low-title" data-testid="pb-low-list">
      <div>
        <h2 id="pb-low-title" className="type-section-title">
          {c.title}
        </h2>
        <p className="type-small text-muted-foreground">{c.hint}</p>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!data ? (
        <p className="type-small text-muted-foreground">{lists.loading}</p>
      ) : data.items.length === 0 ? (
        <p className="type-small text-muted-foreground">{c.empty}</p>
      ) : (
        <>
          <DataTable columns={columns} rows={data.items} ariaLabel={c.title} stackOnPhone />
          <Footer page={page} setPage={setPage} totalPages={totalPages} total={data.total} />
        </>
      )}
    </section>
  );
}

type NearRow = NearExpiryRow & { id: string };

function NearExpiry() {
  const c = lists.near;
  const { page, setPage, data, error, totalPages } = useAlertList<NearRow>('alerts/near-expiry');
  // each batch row has its own id (the API names it batchId)
  const rows: NearRow[] = (data?.items ?? []).map((r) => ({ ...r, id: r.batchId }));
  const columns: DataTableColumn<NearRow>[] = [
    { id: 'name', header: c.name, cell: (r) => r.name },
    { id: 'batch', header: c.batch, cell: (r) => r.batchNumber },
    { id: 'expiry', header: c.expiry, cell: (r) => formatDate(r.expiryDate) },
    { id: 'units', header: c.onHand, cell: (r) => String(r.quantityOnHand) },
    {
      id: 'left',
      header: '',
      cell: (r) => (
        <Badge variant={r.daysLeft < 0 ? 'navy' : 'info'}>
          {r.daysLeft < 0
            ? c.expired
            : r.daysLeft === 0
              ? c.today
              : oneIfOne(c.daysLeft.replace('{n}', String(r.daysLeft)), r.daysLeft)}
        </Badge>
      ),
    },
  ];
  return (
    <section className="section-stack" aria-labelledby="pb-near-title" data-testid="pb-near-list">
      <div>
        <h2 id="pb-near-title" className="type-section-title">
          {c.title}
        </h2>
        <p className="type-small text-muted-foreground">
          {c.hint.replace('{days}', String(data?.soonDays ?? ''))}
        </p>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!data ? (
        <p className="type-small text-muted-foreground">{lists.loading}</p>
      ) : rows.length === 0 ? (
        <p className="type-small text-muted-foreground">{c.empty}</p>
      ) : (
        <>
          <DataTable columns={columns} rows={rows} ariaLabel={c.title} stackOnPhone />
          <Footer page={page} setPage={setPage} totalPages={totalPages} total={data.total} />
        </>
      )}
    </section>
  );
}

/** The low-stock and near-expiry lists of this branch, shown under the Stock overview. */
export function StockAlertsPanel() {
  return (
    <div className="grid gap-[var(--sp-5)] [grid-template-columns:repeat(auto-fit,minmax(min(100%,24rem),1fr))]">
      <LowStock />
      <NearExpiry />
    </div>
  );
}
