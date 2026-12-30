'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { SelectField } from '@/components/ui/field';
import { SearchBox } from '@/components/ui/search-box';
import { StatusBadge } from '@/components/ui/status-badge';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import type { HqCounts, IndigoOverview } from '@/lib/indigo/types';
import { statusEntry } from '@/lib/status/status-map';
import { cn } from '@/lib/utils';

const copy = staffCopy.admin.hq;
const list = staffCopy.hqUi.home;
type Row = IndigoOverview['items'][number];

/** More rows than this are split into pages (the list the page already loaded; no new request). */
const PAGE_SIZE = 25;

const rowButton = cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'touch-target');

/**
 * The hospitals card of the HQ home: a toolbar (search, status), the table and a footer
 * with the record count and the page. Search and the status filter work on the list that is already loaded.
 */
export function HqHospitalsTable({ rows, counts }: { rows: Row[]; counts: HqCounts[] | null }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const byHospital = useMemo(() => new Map((counts ?? []).map((c) => [c.hospitalId, c])), [counts]);
  const statuses = useMemo(() => Array.from(new Set(rows.map((r) => r.status))), [rows]);
  const needle = query.trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      (status === '' || r.status === status) &&
      (needle === '' ||
        r.name.toLowerCase().includes(needle) ||
        r.code.toLowerCase().includes(needle)),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const shown = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const columns: DataTableColumn<Row>[] = [
    {
      id: 'name',
      header: copy.colName,
      cell: (h) => (
        <Link href={`/admin/hospitals/${h.id}`} className="font-semibold hover:underline">
          {h.name}
        </Link>
      ),
    },
    { id: 'code', header: copy.colCode, cell: (h) => h.code },
    { id: 'branches', header: copy.tabBranches, cell: (h) => h.branches.length },
    {
      id: 'modules',
      header: copy.colModules,
      cell: (h) => h.modules.join(', '),
    },
    {
      id: 'status',
      header: copy.colStatus,
      cell: (h) => <StatusBadge kind="hospital" value={h.status} />,
    },
    ...(counts
      ? [
          {
            id: 'visits',
            header: copy.colVisitsToday,
            cell: (h: Row) => byHospital.get(h.id)?.visitsToday ?? '-',
          },
          {
            id: 'last',
            header: copy.colLastActivity,
            cell: (h: Row) => {
              const last = byHospital.get(h.id)?.lastActivity;
              return last ? formatDateTime(last) : copy.noActivity;
            },
          },
        ]
      : []),
    {
      id: 'open',
      header: '',
      cell: (h) => (
        <span className="hq-row-links">
          <Link href={`/admin/hospitals/${h.id}`} className={rowButton}>
            {copy.open}
          </Link>
          <Link
            href={`/admin/hospitals/${h.id}?tab=modules`}
            className={rowButton}
            aria-label={fill(copy.shortcutAria, { tab: copy.tabModules, name: h.name })}
          >
            {copy.tabModules}
          </Link>
          <Link
            href={`/admin/hospitals/${h.id}?tab=users`}
            className={rowButton}
            aria-label={fill(copy.shortcutAria, { tab: copy.tabSuperAdmin, name: h.name })}
          >
            {copy.tabSuperAdmin}
          </Link>
        </span>
      ),
    },
  ];
  return (
    <section className="hq-list-card" aria-label={list.hospitalsHeading} data-testid="hq-hospitals">
      <div className="kit-toolbar hq-list-toolbar">
        <h2 className="type-section-title">{list.directoryHeading}</h2>
        <SearchBox
          label={list.searchLabel}
          placeholder={list.searchPlaceholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
        />
        <SelectField
          label={list.statusLabel}
          hideLabel
          narrow
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <option value="">{list.allStatuses}</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {statusEntry('hospital', s)?.label ?? s}
            </option>
          ))}
        </SelectField>
      </div>
      {shown.length === 0 ? (
        <p className="hq-list-empty type-label text-muted-foreground">{list.noMatch}</p>
      ) : (
        <DataTable<Row> ariaLabel={list.hospitalsHeading} rows={shown} columns={columns} />
      )}
      <footer className="hq-list-foot type-small text-muted-foreground">
        <span>
          {filtered.length === 1 ? list.recordOne : fill(list.records, { n: filtered.length })}
        </span>
        <span className="hq-list-pager">
          {pages > 1 ? (
            <button type="button" disabled={current <= 1} onClick={() => setPage(current - 1)}>
              {list.previous}
            </button>
          ) : null}
          {fill(list.pageOf, { page: current, pages })}
          {pages > 1 ? (
            <button type="button" disabled={current >= pages} onClick={() => setPage(current + 1)}>
              {list.next}
            </button>
          ) : null}
        </span>
      </footer>
    </section>
  );
}
