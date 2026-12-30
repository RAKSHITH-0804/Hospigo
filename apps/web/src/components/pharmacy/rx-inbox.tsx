'use client';

import { Printer, Receipt } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChangeInSettings } from '@/components/pharmacy/settings/change-in-settings';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import Link from 'next/link';
import { Button, buttonVariants } from '@/components/ui/button';
import { counterRxHref } from '@/lib/pharmacy/billing-links';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { Segmented } from '@/components/ui/segmented';
import { TwoLine } from '@/components/ui/two-line';
import { EmptyState } from '@/components/states/empty-state';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import {
  getPrescription,
  listPrescriptions,
  listViewLog,
  markLine,
} from '@/lib/pharmacy/rx-client';
import { readableDose, readableDuration, readableFrequency } from '@/lib/pharmacy/rx-readable';
import { doctorLabel } from '@/lib/pharmacy/doctor-name';
import { expiresText, marksFor, rxErrorMessage } from '@/lib/pharmacy/rx-format';
import type {
  RxDetail,
  RxFilter,
  RxLine,
  RxList,
  RxLog,
  RxLogRow,
  RxMark,
  RxRow,
  RxStatus,
} from '@/lib/pharmacy/rx-types';

const copy = staffCopy.pharmacy.rx;
const paging = staffCopy.pagination;

const STATUS_VARIANT: Record<RxStatus, BadgeVariant> = {
  OPEN: 'info',
  PARTLY_DISPENSED: 'warning',
  COMPLETED: 'success',
  EXPIRED: 'danger',
};
const LINE_VARIANT: Record<string, BadgeVariant> = {
  PENDING: 'neutral',
  GIVEN: 'success',
  PARTLY_GIVEN: 'warning',
  NOT_TAKEN: 'neutral',
  BOUGHT_OUTSIDE: 'info',
  EXPIRED: 'danger',
};
const FILTERS: RxFilter[] = ['open', 'all'];
type View = 'inbox' | 'log';

/**
 * Pharmacy, Prescriptions: the inbox of completed prescriptions of this branch. Search by name, token, phone or
 * UHID; a card shows the days left; opening one is recorded in the view log by the API. People who may dispense
 * or print can mark a line Not taken or Bought outside. The API decides every permission and every state.
 */
export function RxInbox({
  canMark,
  canPrint,
  canBill = false,
  canLog,
  canSettings,
}: {
  canMark: boolean;
  canPrint: boolean;
  /** may open the counter with this prescription (Bill this) */
  canBill?: boolean;
  canLog: boolean;
  canSettings: boolean;
}) {
  const [view, setView] = useState<View>('inbox');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<RxFilter>('open');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<RxList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [log, setLog] = useState<RxLog | null>(null);
  const [logError, setLogError] = useState<string | null>(null);
  const [logPage, setLogPage] = useState(1);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (view !== 'inbox') return;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        void listPrescriptions({ q: q.trim(), filter, page }).then((result) => {
          if (cancelled) return;
          if (result.ok) {
            setData(result.data);
            setError(null);
          } else {
            setError(rxErrorMessage(result));
          }
        });
      },
      q ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [view, q, filter, page, tick]);

  useEffect(() => {
    if (view !== 'log') return;
    let cancelled = false;
    void listViewLog(logPage).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setLog(result.data);
        setLogError(null);
      } else {
        setLogError(rxErrorMessage(result));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [view, logPage]);

  const reload = useCallback(() => setTick((n) => n + 1), []);

  const viewItems = (['inbox', 'log'] as View[])
    .filter((v) => v === 'inbox' || canLog)
    .map((v) => ({ value: v, label: copy.views[v] ?? v }));
  const totalPages = data ? Math.max(Math.ceil(data.total / data.pageSize), 1) : 1;
  const logPages = log ? Math.max(Math.ceil(log.total / log.pageSize), 1) : 1;

  const inboxColumns: DataTableColumn<RxRow & { id: string }>[] = [
    {
      id: 'patient',
      header: copy.table.patient,
      cell: (r) => (
        <TwoLine
          primary={r.patient.name}
          secondary={`${r.patient.uhid}${r.patient.phoneMasked ? ` · ${r.patient.phoneMasked}` : ''}`}
        />
      ),
    },
    {
      id: 'token',
      labelOnPhone: true,
      header: copy.table.token,
      cell: (r) => (r.token ? r.token : copy.none),
      nowrap: true,
    },
    {
      id: 'doctor',
      header: copy.table.doctor,
      cell: (r) => doctorLabel(r.doctorName),
      hideOnPhone: true,
    },
    {
      id: 'items',
      labelOnPhone: true,
      header: copy.table.items,
      cell: (r) => `${r.pendingCount} of ${r.lineCount}`,
      nowrap: true,
    },
    {
      id: 'window',
      header: copy.table.window,
      cell: (r) => (
        <span className={r.expiresInDays <= 0 ? 'text-destructive' : undefined}>
          {expiresText(r.expiresInDays)}
        </span>
      ),
      hideOnPhone: true,
    },
    {
      id: 'status',
      header: copy.table.status,
      cell: (r) => <Badge variant={STATUS_VARIANT[r.status]}>{copy.status[r.status]}</Badge>,
    },
    {
      id: 'action',
      header: copy.table.action,
      cell: (r) => (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-haspopup="dialog"
          aria-label={copy.card.open}
          onClick={() => setOpenId(r.consultationId)}
        >
          {copy.card.openShort}
        </Button>
      ),
    },
  ];

  const logColumns: DataTableColumn<RxLogRow>[] = [
    {
      id: 'when',
      header: copy.log.columns.when,
      cell: (r) => formatDateTime(r.createdAt),
      nowrap: true,
    },
    { id: 'who', header: copy.log.columns.who, cell: (r) => r.viewer.name ?? copy.none },
    {
      id: 'patient',
      header: copy.log.columns.patient,
      cell: (r) => r.patient.name ?? copy.none,
      hideOnPhone: true,
    },
    {
      id: 'action',
      header: copy.log.columns.action,
      cell: (r) => copy.log.actions[r.action] ?? r.action,
    },
  ];

  return (
    <div className="section-stack">
      {viewItems.length > 1 ? (
        <FilterTabs
          label={copy.viewLabel}
          items={viewItems}
          value={view}
          onChange={(value) => setView(value as View)}
        />
      ) : null}

      {view === 'inbox' ? (
        <>
          <div className="rx-tools">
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
            <Segmented
              label={copy.filterLabel}
              options={FILTERS.map((value) => ({ value, label: copy.filters[value] ?? value }))}
              value={filter}
              onChange={(value) => {
                setFilter(value as RxFilter);
                setPage(1);
              }}
            />
          </div>
          {error && !data ? (
            <ErrorState message={error} onRetry={reload} />
          ) : !data ? (
            <p className="type-label text-muted-foreground">{copy.loading}</p>
          ) : data.items.length === 0 ? (
            <EmptyState compact title={q || filter !== 'open' ? copy.empty : copy.emptyInbox} />
          ) : (
            <DataTable
              ariaLabel={copy.table.ariaLabel}
              stacksBelow="snug"
              columns={inboxColumns}
              rows={data.items.map((row) => ({ ...row, id: row.consultationId }))}
            />
          )}
          <Pagination
            page={data ? data.page : 1}
            totalPages={totalPages}
            total={data ? data.total : 0}
            previousLabel={paging.previous}
            nextLabel={paging.next}
            pageOfLabel={paging.pageOf}
            totalLabel={paging.total}
            onPrevious={() => setPage((p) => Math.max(p - 1, 1))}
            onNext={() => setPage((p) => Math.min(p + 1, totalPages))}
          />
          {canSettings ? <ChangeInSettings section="pharmacy-prescriptions" /> : null}
        </>
      ) : (
        <div className="section-stack">
          <h3 className="type-section-title">{copy.log.title}</h3>
          <p className="type-small text-muted-foreground">{copy.log.description}</p>
          {logError && !log ? (
            <ErrorState message={logError} onRetry={() => setLogPage((p) => p)} />
          ) : !log ? (
            <p className="type-label text-muted-foreground">{copy.loading}</p>
          ) : log.items.length === 0 ? (
            <p className="type-label text-muted-foreground">{copy.log.empty}</p>
          ) : (
            <DataTable
              columns={logColumns}
              rows={log.items}
              ariaLabel={copy.log.title}
              stackOnPhone
            />
          )}
          <Pagination
            page={log ? log.page : 1}
            totalPages={logPages}
            total={log ? log.total : 0}
            previousLabel={paging.previous}
            nextLabel={paging.next}
            pageOfLabel={paging.pageOf}
            totalLabel={paging.total}
            onPrevious={() => setLogPage((p) => Math.max(p - 1, 1))}
            onNext={() => setLogPage((p) => Math.min(p + 1, logPages))}
          />
        </div>
      )}

      {openId ? (
        <RxModal
          id={openId}
          canMark={canMark}
          canPrint={canPrint}
          canBill={canBill}
          onClose={() => setOpenId(null)}
          onChanged={reload}
        />
      ) : null}
    </div>
  );
}

function RxModal({
  id,
  canMark,
  canPrint,
  canBill,
  onClose,
  onChanged,
}: {
  id: string;
  canMark: boolean;
  canPrint: boolean;
  canBill: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<RxDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const opened = useRef(false);

  useEffect(() => {
    // Opening is recorded by the API, so ask only once per window (a mark updates the lines in place).
    if (opened.current) return;
    opened.current = true;
    void getPrescription(id).then((result) => {
      if (result.ok) setDetail(result.data);
      else setError(rxErrorMessage(result));
    });
  }, [id]);

  async function mark(line: RxLine, state: RxMark) {
    setBusy(line.id);
    setFlash(null);
    const result = await markLine(line.id, state);
    setBusy(null);
    if (!result.ok) {
      setFlash(rxErrorMessage(result));
      return;
    }
    setDetail((d) =>
      d
        ? {
            ...d,
            lines: d.lines.map((l) =>
              l.id === line.id ? { ...l, state: result.data.state, status: result.data.status } : l,
            ),
          }
        : d,
    );
    onChanged();
  }

  const columns: DataTableColumn<RxLine>[] = detail
    ? [
        {
          id: 'medicine',
          header: copy.detail.columns.medicine,
          cell: (l) => (
            <TwoLine
              primary={l.medicineName}
              secondary={
                l.isUnlisted || l.instructions ? (
                  <>
                    {l.isUnlisted ? <span className="block">{copy.detail.unlisted}</span> : null}
                    {l.instructions ? <span className="block">{l.instructions}</span> : null}
                  </>
                ) : undefined
              }
            />
          ),
        },
        {
          id: 'dose',
          header: copy.detail.columns.dose,
          cell: (l) => readableDose(l),
        },
        {
          id: 'freq',
          header: copy.detail.columns.frequency,
          cell: (l) => readableFrequency(l),
        },
        {
          id: 'duration',
          header: copy.detail.columns.duration,
          cell: (l) => (
            <span className="ui-two-line">
              <span>{readableDuration(l)}</span>
              <small>
                {copy.detail.wholeCourse}: {l.totalDose ?? copy.none}
              </small>
            </span>
          ),
        },
        {
          id: 'status',
          header: copy.detail.columns.status,
          cell: (l) => (
            <div className="rx-line-state">
              <Badge variant={LINE_VARIANT[l.status] ?? 'neutral'}>
                {copy.lineStatus[l.status]}
              </Badge>
              {canMark
                ? marksFor(l.status, detail.status).map((state) => (
                    <Button
                      key={state}
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      aria-label={`${copy.detail.markedLabel.replace('{medicine}', l.medicineName)}: ${copy.detail.marks[state]}`}
                      onClick={() => void mark(l, state)}
                    >
                      {busy === l.id ? copy.detail.marking : copy.detail.marks[state]}
                    </Button>
                  ))
                : null}
            </div>
          ),
        },
      ]
    : [];

  return (
    <Modal
      wide
      title={detail ? copy.detail.title.replace('{name}', detail.patient.name) : copy.title}
      onClose={onClose}
      form
      footer={
        detail ? (
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              {copy.detail.close}
            </Button>
            {canPrint ? (
              <a
                className={buttonVariants({ variant: 'outline' })}
                href={`/app/pharmacy/prescriptions/${encodeURIComponent(detail.consultationId)}/print`}
                target="_blank"
                rel="noreferrer"
              >
                <Printer aria-hidden="true" />
                {copy.detail.print}
              </a>
            ) : null}
            {canBill && (detail.status === 'OPEN' || detail.status === 'PARTLY_DISPENSED') ? (
              <Link
                className={buttonVariants({ variant: 'default' })}
                href={counterRxHref(detail.consultationId)}
                data-testid="pb-bill-this"
              >
                <Receipt aria-hidden="true" />
                {copy.detail.billThis}
              </Link>
            ) : null}
          </>
        ) : undefined
      }
    >
      {error ? (
        <ErrorState message={error} onRetry={() => setError(null)} />
      ) : !detail ? (
        <p className="type-label text-muted-foreground">{copy.loading}</p>
      ) : (
        <div className="section-stack">
          <div className="rx-summary">
            <div className="rx-summary-state">
              <Badge variant={STATUS_VARIANT[detail.status]}>{copy.status[detail.status]}</Badge>
              <span className="type-small">{expiresText(detail.expiresInDays)}</span>
            </div>
            <dl>
              <Fact label={copy.detail.uhid} value={detail.patient.uhid} />
              <Fact label={copy.detail.phone} value={detail.patient.phone ?? copy.none} />
              <Fact label={copy.detail.doctor} value={detail.doctorName} />
              <Fact label={copy.detail.completed} value={formatDateTime(detail.completedAt)} />
            </dl>
          </div>
          <DataTable
            columns={columns}
            rows={detail.lines}
            ariaLabel={copy.detail.title.replace('{name}', detail.patient.name)}
            stackOnPhone
            stacksBelow="tight"
          />
          {detail.advice ? (
            <p className="type-small">
              <span className="type-label-strong">{copy.detail.advice}: </span>
              {detail.advice}
            </p>
          ) : null}
          <p className="type-small text-muted-foreground">
            {copy.detail.validity.replace('{n}', String(detail.validDays))} · {copy.detail.opened}
          </p>
          {flash ? <Alert tone="danger">{flash}</Alert> : null}
        </div>
      )}
    </Modal>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="type-small text-muted-foreground">{label}</dt>
      <dd className="type-label">{value}</dd>
    </div>
  );
}
