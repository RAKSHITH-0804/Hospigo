'use client';

import { useEffect, useRef, useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Pagination } from '@/components/ui/pagination';
import { Panel } from '@/components/ui/panel';
import { SearchBox } from '@/components/ui/search-box';
import { staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import type { Page } from '@/lib/billing/types';

const paging = staffCopy.pagination;

/**
 * A list of money documents with search and pages. The first page comes from the server; later ones from a route
 * handler of this app, never the API directly.
 */
export function PagedList<T extends { id: string }>({
  endpoint,
  initial,
  words,
  columns,
}: {
  endpoint: string;
  initial: Page<T> | null;
  words: {
    title: string;
    description: string;
    search: string;
    /** Short enough to be read whole on a phone; `search` stays the field's name. */
    placeholder: string;
    empty: string;
    emptyAll: string;
  };
  columns: DataTableColumn<T>[];
}) {
  const [data, setData] = useState(initial);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(initial === null);
  const [tick, setTick] = useState(0);
  const first = useRef(initial !== null);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        setLoading(true);
        setFailed(false);
        const query = new URLSearchParams({ page: String(page) });
        if (q.trim()) query.set('q', q.trim());
        fetch(`${endpoint}?${query.toString()}`, { cache: 'no-store', signal: controller.signal })
          .then(async (response) => {
            if (!response.ok) throw new Error('refused');
            const body = (await response.json()) as Page<T>;
            if (controller.signal.aborted) return;
            setData(body);
            setLoading(false);
          })
          .catch(() => {
            if (controller.signal.aborted) return;
            setFailed(true);
            setLoading(false);
          });
      },
      q ? staffScreenConfig.searchDebounceMs : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [endpoint, q, page, tick]);

  if (!data) {
    return (
      <ErrorState
        message={staffCopy.billingArea.bills.loadError}
        onRetry={() => setTick((n) => n + 1)}
      />
    );
  }
  const totalPages = Math.max(Math.ceil(data.total / data.pageSize), 1);
  return (
    <Panel
      table
      title={words.title}
      hint={words.description}
      className="billing-list billing-paged"
      action={
        <SearchBox
          className="billing-panel-search"
          label={words.search}
          placeholder={words.placeholder}
          value={q}
          maxLength={60}
          onChange={(event) => {
            setQ(event.target.value);
            setPage(1);
          }}
        />
      }
    >
      {failed ? <Alert tone="danger">{staffCopy.billingArea.bills.loadError}</Alert> : null}
      {data.items.length === 0 ? (
        <EmptyState title={q ? words.empty : words.emptyAll} />
      ) : (
        <div aria-busy={loading}>
          <DataTable<T>
            columns={columns}
            rows={data.items}
            ariaLabel={words.title}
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
    </Panel>
  );
}
