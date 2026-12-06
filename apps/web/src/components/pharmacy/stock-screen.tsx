'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ReceiveGoodsModal } from '@/components/pharmacy/receive-goods-modal';
import { StockBatchModal, STATUS_VARIANT } from '@/components/pharmacy/stock-batch-modal';
import { StockReceiptModal } from '@/components/pharmacy/stock-receipt-modal';
import { SettingsHelp } from '@/components/settings/settings-help';
import { ErrorState } from '@/components/states/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { formatPaise } from '@/config/money';
import { settingsScreenConfig, staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor } from '@/lib/patients/client';
import {
  listBatches,
  listOverview,
  listReceipts,
  saveStockSettings,
} from '@/lib/pharmacy/stock-client';
import { stockErrorMessage } from '@/lib/pharmacy/stock-errors';
import { breakdownText, dateText, totalUnitsText } from '@/lib/pharmacy/stock-format';
import type {
  BatchFilter,
  BatchRow,
  BatchesResponse,
  OverviewFilter,
  OverviewResponse,
  OverviewRow,
  ReceiptResult,
  ReceiptSummary,
  ReceiptsResponse,
  StockView,
} from '@/lib/pharmacy/stock-types';

const copy = staffCopy.pharmacy.stock;
const paging = staffCopy.pagination;

const VIEWS: StockView[] = ['shelf', 'batches', 'receipts'];
const OVERVIEW_FILTERS: OverviewFilter[] = ['all', 'low', 'expiring', 'expired', 'out'];
const BATCH_FILTERS: BatchFilter[] = ['available', 'expiring', 'expired', 'empty', 'all'];

type Flash = { kind: 'ok' | 'error'; text: string } | null;
type Slot<T> = { data: T | null; error: string | null };

/**
 * Pharmacy, Stock: what is on the shelf of this branch (one row per medicine), the batches, and the goods
 * received. People with the permission can receive goods, correct a batch and set the expiring-soon days.
 * The API decides every permission and every number; this screen only asks and shows.
 */
export function StockScreen({
  initial,
  initialErrorCode,
  canReceive,
  canAdjust,
  canSettings,
}: {
  initial: OverviewResponse | null;
  initialErrorCode: string | null;
  canReceive: boolean;
  canAdjust: boolean;
  canSettings: boolean;
}) {
  const [view, setView] = useState<StockView>('shelf');
  const [q, setQ] = useState('');
  const [overviewFilter, setOverviewFilter] = useState<OverviewFilter>('all');
  const [batchFilter, setBatchFilter] = useState<BatchFilter>('available');
  const [page, setPage] = useState(1);
  const [shelf, setShelf] = useState<Slot<OverviewResponse>>({
    data: initial,
    error: initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  });
  const [batches, setBatches] = useState<Slot<BatchesResponse>>({ data: null, error: null });
  const [receipts, setReceipts] = useState<Slot<ReceiptsResponse>>({ data: null, error: null });
  const [loading, setLoading] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [flash, setFlash] = useState<Flash>(null);
  const [receiving, setReceiving] = useState(false);
  const [openBatch, setOpenBatch] = useState<string | null>(null);
  const [openReceipt, setOpenReceipt] = useState<string | null>(null);
  const [days, setDays] = useState(String(initial?.expiringSoonDays ?? ''));
  const [savingDays, setSavingDays] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    if (flash?.kind !== 'ok') return;
    const timer = setTimeout(() => setFlash(null), settingsScreenConfig.savedMessageMs);
    return () => clearTimeout(timer);
  }, [flash]);

  // View, search, filter, page and any saved change ask the API again (after a pause while typing).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let live = true;
    const timer = setTimeout(
      () => {
        setLoading(true);
        const done = <T,>(
          set: (slot: Slot<T>) => void,
          result: { ok: true; data: T } | { ok: false; code: string },
        ) => {
          if (!live) return;
          setLoading(false);
          set(
            result.ok
              ? { data: result.data, error: null }
              : { data: null, error: errorMessageFor(result.code) },
          );
        };
        const query = q.trim();
        if (view === 'shelf') {
          void listOverview({ q: query, filter: overviewFilter, page }).then((r) =>
            done(setShelf, r),
          );
        } else if (view === 'batches') {
          void listBatches({ q: query, filter: batchFilter, page }).then((r) =>
            done(setBatches, r),
          );
        } else {
          void listReceipts({ q: query, page }).then((r) => done(setReceipts, r));
        }
      },
      q ? staffScreenConfig.searchDebounceMs : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [view, q, overviewFilter, batchFilter, page, reloadTick]);

  const reload = () => setReloadTick((n) => n + 1);

  function onReceived(result: ReceiptResult) {
    setReceiving(false);
    const text = (result.replay ? copy.receive.replayed : copy.receive.saved)
      .replace('{invoice}', result.supplierInvoiceNo)
      .replace('{total}', formatPaise(result.totalPaise));
    setFlash({ kind: 'ok', text });
    reload();
  }

  async function onSaveDays(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = days.trim();
    const n = /^\d{1,4}$/.test(text) ? Number(text) : NaN;
    const min = 1;
    const max = 730;
    if (!Number.isInteger(n) || n < min || n > max) {
      setFlash({
        kind: 'error',
        text: copy.settings.invalid.replace('{min}', String(min)).replace('{max}', String(max)),
      });
      return;
    }
    if (savingDays) return;
    setSavingDays(true);
    const result = await saveStockSettings(n);
    setSavingDays(false);
    if (!result.ok) {
      setFlash({ kind: 'error', text: stockErrorMessage(result) });
      return;
    }
    setDays(String(result.data.expiringSoonDays));
    setFlash({ kind: 'ok', text: copy.settings.saved });
    reload();
  }

  const slot = view === 'shelf' ? shelf : view === 'batches' ? batches : receipts;
  const data = slot.data;

  // The receipts list needs the receive permission (the API refuses it otherwise), so only those people get the view.
  const viewItems = VIEWS.filter((value) => value !== 'receipts' || canReceive).map((value) => ({
    value,
    label: copy.views[value] ?? value,
  }));
  const filterItems =
    view === 'shelf'
      ? OVERVIEW_FILTERS.map((value) => ({ value, label: copy.overviewFilters[value] ?? value }))
      : view === 'batches'
        ? BATCH_FILTERS.map((value) => ({ value, label: copy.batchFilters[value] ?? value }))
        : [];
  const filterValue = view === 'shelf' ? overviewFilter : batchFilter;

  const total = data ? data.total : 0;
  const pageSize = data ? data.pageSize : 1;
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);

  return (
    <div className="section-stack">
      <div className="cluster">
        {canReceive ? (
          <Button type="button" aria-haspopup="dialog" onClick={() => setReceiving(true)}>
            {copy.receive.button}
          </Button>
        ) : null}
      </div>

      <div className="cluster-end">
        <FilterTabs
          label={copy.viewLabel}
          items={viewItems}
          value={view}
          onChange={(value) => {
            setView(value as StockView);
            setPage(1);
            setQ('');
            setReloadTick((n) => n + 1);
          }}
        />
        <SearchBox
          label={copy.searchLabel}
          placeholder={copy.searchPlaceholders[view] ?? ''}
          value={q}
          maxLength={60}
          onChange={(event) => {
            setQ(event.target.value);
            setPage(1);
          }}
        />
      </div>
      {filterItems.length > 0 ? (
        <FilterTabs
          label={copy.filterLabel}
          items={filterItems}
          value={filterValue}
          onChange={(value) => {
            if (view === 'shelf') setOverviewFilter(value as OverviewFilter);
            else setBatchFilter(value as BatchFilter);
            setPage(1);
          }}
        />
      ) : null}

      {flash && !receiving ? (
        <p
          role={flash.kind === 'error' ? 'alert' : 'status'}
          className={`type-label ${flash.kind === 'error' ? 'text-destructive' : 'text-foreground'}`}
        >
          {flash.text}
        </p>
      ) : null}

      {slot.error && !data ? (
        <ErrorState message={slot.error} onRetry={reload} />
      ) : !data ? (
        <p className="type-label text-muted-foreground">{copy.loading}</p>
      ) : data.items.length === 0 ? (
        <p className="type-label text-muted-foreground">
          {q || filterValue !== (view === 'shelf' ? 'all' : 'available')
            ? copy.empty
            : view === 'shelf'
              ? copy.emptyShelf
              : view === 'batches'
                ? copy.emptyBatches
                : copy.emptyReceipts}
        </p>
      ) : (
        <div aria-busy={loading || undefined}>
          {view === 'shelf' ? (
            <DataTable<OverviewRow & { id: string }>
              ariaLabel={copy.views.shelf}
              columns={shelfColumns()}
              rows={(data as OverviewResponse).items.map((r) => ({ ...r, id: r.medicineId }))}
              stackOnPhone
            />
          ) : view === 'batches' ? (
            <DataTable<BatchRow>
              ariaLabel={copy.views.batches}
              columns={batchColumns((data as BatchesResponse).canSeeCost, setOpenBatch)}
              rows={(data as BatchesResponse).items}
              stackOnPhone
            />
          ) : (
            <DataTable<ReceiptSummary>
              ariaLabel={copy.views.receipts}
              columns={receiptColumns(setOpenReceipt)}
              rows={(data as ReceiptsResponse).items}
              stackOnPhone
            />
          )}
        </div>
      )}
      <Pagination
        page={data ? data.page : 1}
        totalPages={totalPages}
        total={total}
        previousLabel={paging.previous}
        nextLabel={paging.next}
        pageOfLabel={paging.pageOf}
        totalLabel={paging.total}
        onPrevious={() => setPage((p) => Math.max(p - 1, 1))}
        onNext={() => setPage((p) => Math.min(p + 1, totalPages))}
      />

      {canSettings ? (
        <form
          className="cluster-end"
          noValidate
          aria-label={copy.settings.title}
          onSubmit={(event) => void onSaveDays(event)}
        >
          <InputField
            label={copy.settings.label}
            hint={copy.settings.hint}
            inputMode="numeric"
            value={days}
            maxLength={4}
            onChange={(event) => setDays(event.target.value)}
          />
          <Button type="submit" variant="outline" disabled={savingDays}>
            {savingDays ? copy.settings.saving : copy.settings.save}
          </Button>
        </form>
      ) : null}

      <SettingsHelp pageId="pharmacy-stock" page={copy.help} />

      {receiving ? (
        <ReceiveGoodsModal onClose={() => setReceiving(false)} onSaved={onReceived} />
      ) : null}
      {openBatch ? (
        <StockBatchModal
          batchId={openBatch}
          canAdjust={canAdjust}
          onClose={() => setOpenBatch(null)}
          onChanged={reload}
        />
      ) : null}
      {openReceipt ? (
        <StockReceiptModal receiptId={openReceipt} onClose={() => setOpenReceipt(null)} />
      ) : null}
    </div>
  );
}

/** A dash for the eye and "Column: none" for a screen reader (a card on a phone has no header row to read). */
function EmptyCell({ column }: { column: string }) {
  return (
    <>
      <span aria-hidden="true">{copy.none}</span>
      <span className="sr-only">{copy.emptyCell.replace('{column}', column)}</span>
    </>
  );
}

function unitsOrEmpty(units: number, structure: OverviewRow, column: string): ReactNode {
  if (units === 0) {
    return <EmptyCell column={column} />;
  }
  return totalUnitsText(units, structure);
}

function shelfColumns(): DataTableColumn<OverviewRow & { id: string }>[] {
  const c = copy.shelf.columns;
  return [
    {
      id: 'medicine',
      header: c.medicine,
      cell: (r) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{r.name}</span>
          <span className="type-small text-muted-foreground">{r.code}</span>
        </div>
      ),
    },
    {
      id: 'onShelf',
      header: c.onShelf,
      cell: (r) => (
        <div className="flex flex-col">
          <span>{breakdownText(r.sellable, r)}</span>
          <span className="type-small text-muted-foreground">
            {totalUnitsText(r.sellableUnits, r)}
          </span>
        </div>
      ),
    },
    {
      id: 'expiring',
      header: c.expiringSoon,
      hideOnPhone: true,
      cell: (r) => unitsOrEmpty(r.expiringUnits, r, c.expiringSoon),
    },
    {
      id: 'expired',
      header: c.expired,
      hideOnPhone: true,
      cell: (r) => unitsOrEmpty(r.expiredUnits, r, c.expired),
    },
    {
      id: 'earliest',
      header: c.earliest,
      hideOnPhone: true,
      nowrap: true,
      cell: (r) =>
        r.earliestExpiry ? dateText(r.earliestExpiry) : <EmptyCell column={c.earliest} />,
    },
    {
      id: 'status',
      header: c.status,
      cell: (r) =>
        !r.active ? (
          <Badge variant="neutral">{copy.shelf.inactive}</Badge>
        ) : r.outOfStock ? (
          <Badge variant="danger">{copy.shelf.out}</Badge>
        ) : r.belowReorder ? (
          <Badge variant="warning">{copy.shelf.low}</Badge>
        ) : (
          <Badge variant="success">{copy.shelf.ok}</Badge>
        ),
    },
  ];
}

function batchColumns(
  canSeeCost: boolean,
  open: (id: string) => void,
): DataTableColumn<BatchRow>[] {
  const c = copy.batches.columns;
  return [
    {
      id: 'medicine',
      header: c.medicine,
      cell: (r) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{r.medicineName}</span>
          <span className="type-small text-muted-foreground">{r.medicineCode}</span>
        </div>
      ),
    },
    { id: 'batch', header: c.batch, cell: (r) => r.batchNumber },
    {
      id: 'expiry',
      header: c.expiry,
      nowrap: true,
      cell: (r) => (
        <div className="flex flex-col">
          <span>{dateText(r.expiryDate)}</span>
          <span className="type-small text-muted-foreground">{daysText(r.daysToExpiry)}</span>
        </div>
      ),
    },
    {
      id: 'quantity',
      header: c.quantity,
      cell: (r) => (
        <div className="flex flex-col">
          <span>{breakdownText(r.breakdown, r)}</span>
          <span className="type-small text-muted-foreground">
            {totalUnitsText(r.quantityUnits, r)}
          </span>
        </div>
      ),
    },
    { id: 'mrp', header: c.mrp, hideOnPhone: true, cell: (r) => formatPaise(r.mrpPerPackPaise) },
    ...(canSeeCost
      ? [
          {
            id: 'cost',
            header: c.cost,
            hideOnPhone: true,
            cell: (r: BatchRow) =>
              r.costPerPackPaise === undefined ? (
                <EmptyCell column={c.cost} />
              ) : (
                formatPaise(r.costPerPackPaise)
              ),
          } satisfies DataTableColumn<BatchRow>,
        ]
      : []),
    {
      id: 'status',
      header: c.status,
      cell: (r) => (
        <Badge variant={STATUS_VARIANT[r.status]}>
          {copy.batches.status[r.status] ?? r.status}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: (r) => (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-haspopup="dialog"
          aria-label={copy.batches.openLabel
            .replace('{batch}', r.batchNumber)
            .replace('{medicine}', r.medicineName)}
          onClick={() => open(r.id)}
        >
          {copy.batches.open}
        </Button>
      ),
    },
  ];
}

function daysText(days: number): string {
  if (days === 0) return copy.batches.expiresToday;
  return days > 0
    ? copy.batches.daysLeft.replace('{n}', String(days))
    : copy.batches.expiredAgo.replace('{n}', String(-days));
}

function receiptColumns(open: (id: string) => void): DataTableColumn<ReceiptSummary>[] {
  const c = copy.receipts.columns;
  return [
    {
      id: 'invoice',
      header: c.invoice,
      cell: (r) => <span className="type-label-strong">{r.supplierInvoiceNo}</span>,
    },
    { id: 'supplier', header: c.supplier, cell: (r) => r.supplierName },
    { id: 'date', header: c.date, nowrap: true, cell: (r) => dateText(r.receivedDate) },
    {
      id: 'lines',
      header: c.lines,
      hideOnPhone: true,
      cell: (r) => copy.receipts.lines.replace('{n}', String(r.lineCount)),
    },
    { id: 'total', header: c.total, cell: (r) => formatPaise(r.totalPaise) },
    {
      id: 'actions',
      header: '',
      cell: (r) => (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-haspopup="dialog"
          aria-label={copy.receipts.openLabel.replace('{invoice}', r.supplierInvoiceNo)}
          onClick={() => open(r.id)}
        >
          {copy.receipts.open}
        </Button>
      ),
    },
  ];
}
