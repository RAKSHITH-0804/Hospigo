'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { StockAuditPanel } from '@/components/pharmacy/stock-audit-panel';
import { StockReturnsPanel } from '@/components/pharmacy/stock-returns-panel';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, TextareaField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { FormActions, FormGrid } from '@/components/ui/form-blocks';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { newIdempotencyKey } from '@/lib/opd/client';
import { actionErrorMessage } from '@/lib/pharmacy/actions-errors';
import { disposeBatch, writeOffBatch } from '@/lib/pharmacy/actions-client';
import { ACTION_NOTICE_KINDS } from '@/lib/pharmacy/actions-types';
import { breakdownText, dateText } from '@/lib/pharmacy/stock-format';
import { listBatches } from '@/lib/pharmacy/stock-client';
import type { BatchRow, BatchesResponse } from '@/lib/pharmacy/stock-types';
import { listNotices, markNoticeRead } from '@/lib/pharmacy/transfer-client';
import type { PharmacyNotice } from '@/lib/pharmacy/transfer-types';
import { Panel } from '@/components/ui/panel';

const copy = staffCopy.pharmacy.actions;
const paging = staffCopy.pagination;
const WHOLE = /^\d{1,7}$/;

type Section = 'shelf' | 'returns' | 'audit';

/**
 * Pharmacy, Stock changes: write-off and disposal of expired stock (on the batch list), supplier returns and the stock
 * audit. Writing off, disposing and returning need pharmacy.stock.writeoff; starting an audit and counting need
 * pharmacy.stock.adjust; approving or cancelling needs pharmacy.stock.audit. The API decides every permission and every
 * number; this screen only hides what the person may not use.
 */
export function StockChangesScreen({
  canWriteOff,
  canCount,
  canAudit,
}: {
  canWriteOff: boolean;
  canCount: boolean;
  canAudit: boolean;
}) {
  const sections: Section[] = [
    ...(canWriteOff ? (['shelf', 'returns'] as const) : []),
    ...(canCount ? (['audit'] as const) : []),
  ];
  const [section, setSection] = useState<Section>(sections[0] ?? 'shelf');
  const [notices, setNotices] = useState<PharmacyNotice[]>([]);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const loadNotices = useCallback(() => {
    void listNotices().then((result) => {
      if (alive.current && result.ok) {
        setNotices(result.data.items.filter((n) => ACTION_NOTICE_KINDS.some((k) => k === n.kind)));
      }
    });
  }, []);
  useEffect(loadNotices, [loadNotices]);

  async function onRead(id: string) {
    const result = await markNoticeRead(id);
    if (result.ok && alive.current) setNotices((list) => list.filter((n) => n.id !== id));
  }

  return (
    <div className="section-stack">
      <p className="sr-only">{copy.description}</p>
      {notices.map((n) => (
        <Alert key={n.id} tone="info" title={copy.notices.title}>
          <span>
            {(copy.notices[n.kind] ?? '')
              .replace('{units}', String(n.details.units ?? 0))
              .replace('{batches}', String(n.details.batches ?? 0))
              .replace('{lines}', String(n.details.lines ?? 0))
              .replace('{plus}', String(n.details.plus ?? 0))
              .replace('{minus}', String(n.details.minus ?? 0))}
          </span>{' '}
          <Button type="button" size="sm" variant="outline" onClick={() => void onRead(n.id)}>
            {copy.notices.markRead}
          </Button>
        </Alert>
      ))}
      {sections.length > 1 ? (
        <div className="ph-page-tabs" title={copy.description}>
          <FilterTabs
            label={copy.sectionsLabel}
            items={sections.map((value) => ({ value, label: copy.sections[value] ?? value }))}
            value={section}
            onChange={(value) => setSection(value as Section)}
          />
        </div>
      ) : null}
      {section === 'shelf' && canWriteOff ? <ShelfPanel onChanged={loadNotices} /> : null}
      {section === 'returns' && canWriteOff ? <StockReturnsPanel onChanged={loadNotices} /> : null}
      {section === 'audit' && canCount ? (
        <StockAuditPanel canAudit={canAudit} onChanged={loadNotices} />
      ) : null}
    </div>
  );
}

/** The batches of this branch with a Write off button, and a Dispose button on an expired one. */
function ShelfPanel({ onChanged }: { onChanged: () => void }) {
  const c = copy.shelf;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'available' | 'expired'>('available');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<BatchesResponse | null>(null);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  const [action, setAction] = useState<{ kind: 'writeOff' | 'dispose'; batch: BatchRow } | null>(
    null,
  );
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(
      () => {
        void listBatches({ q: q.trim(), filter, page }).then((result) => {
          if (cancelled) return;
          if (result.ok) {
            setData(result.data);
            setError(false);
          } else {
            setError(true);
          }
        });
      },
      q ? staffScreenConfig.searchDebounceMs : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, filter, page, tick]);

  const totalPages = data ? Math.max(Math.ceil(data.total / data.pageSize), 1) : 1;
  const columns: DataTableColumn<BatchRow>[] = [
    {
      id: 'medicine',
      header: c.columns.medicine,
      cell: (r) => (
        <>
          <span className="type-label-strong">{r.medicineName}</span>{' '}
          <span className="type-small text-muted-foreground">{r.medicineCode}</span>
        </>
      ),
    },
    { id: 'batch', header: c.columns.batch, cell: (r) => r.batchNumber, nowrap: true },
    {
      id: 'expiry',
      header: c.columns.expiry,
      cell: (r) => (
        <>
          {dateText(r.expiryDate)} {r.expired ? <Badge variant="danger">{c.expired}</Badge> : null}
        </>
      ),
      nowrap: true,
      hideOnPhone: true,
    },
    { id: 'onHand', header: c.columns.onHand, cell: (r) => breakdownText(r.breakdown, r) },
    {
      id: 'actions',
      header: c.columns.actions,
      cell: (r) => (
        <div className="cluster">
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-haspopup="dialog"
            onClick={() => setAction({ kind: 'writeOff', batch: r })}
          >
            {c.writeOff}
          </Button>
          {r.expired && r.quantityUnits > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-haspopup="dialog"
              onClick={() => setAction({ kind: 'dispose', batch: r })}
            >
              {c.dispose}
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <Panel
      title={staffCopy.pharmacy.nav.items.changes ?? copy.sections.shelf ?? ''}
      table
      action={
        <div className="ph-tools">
          <SearchBox
            label={c.searchLabel}
            placeholder={c.searchPlaceholder}
            value={q}
            maxLength={60}
            onChange={(event) => {
              setQ(event.target.value);
              setPage(1);
            }}
          />
        </div>
      }
    >
      <div className="ph-panel-body">
        <FilterTabs
          label={c.filterLabel}
          items={(['available', 'expired'] as const).map((value) => ({
            value,
            label: c.filters[value] ?? value,
          }))}
          value={filter}
          onChange={(value) => {
            setFilter(value as 'available' | 'expired');
            setPage(1);
          }}
        />
        {flash ? <Alert tone="success">{flash}</Alert> : null}
        {error && !data ? (
          <ErrorState message={copy.loadError} onRetry={() => setTick((n) => n + 1)} />
        ) : !data ? (
          <p className="type-label text-muted-foreground">{copy.loading}</p>
        ) : data.items.length === 0 ? (
          <p className="type-label text-muted-foreground">{c.empty}</p>
        ) : (
          <DataTable columns={columns} rows={data.items} ariaLabel={c.columns.batch} stackOnPhone />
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
        {action ? (
          <ShelfActionModal
            kind={action.kind}
            batch={action.batch}
            onClose={() => setAction(null)}
            onDone={(text) => {
              setAction(null);
              setFlash(text);
              setTick((n) => n + 1);
              onChanged();
            }}
          />
        ) : null}
      </div>
    </Panel>
  );
}

function ShelfActionModal({
  kind,
  batch,
  onClose,
  onDone,
}: {
  kind: 'writeOff' | 'dispose';
  batch: BatchRow;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const c = copy.shelf;
  const dispose = kind === 'dispose';
  const [units, setUnits] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // one key per request: a change of the request gets a new key, a retry of the same request keeps it
  const keyRef = useRef(newIdempotencyKey());
  const touch = () => {
    keyRef.current = newIdempotencyKey();
  };

  async function onSave() {
    const typed = units.trim();
    if (!(dispose && typed === '') && (!WHOLE.test(typed) || Number(typed) < 1)) {
      return setMessage(c.needUnits);
    }
    if (!dispose && reason.trim() === '') return setMessage(c.needReason);
    setBusy(true);
    setMessage(null);
    const result = dispose
      ? await disposeBatch({
          batchId: batch.id,
          ...(typed ? { quantityUnits: Number(typed) } : {}),
          ...(reason.trim() ? { reason: reason.trim() } : {}),
          idempotencyKey: keyRef.current,
        })
      : await writeOffBatch({
          batchId: batch.id,
          quantityUnits: Number(typed),
          reason: reason.trim(),
          idempotencyKey: keyRef.current,
        });
    setBusy(false);
    if (!result.ok) return setMessage(actionErrorMessage(result));
    onDone(
      c.done
        .replace('{medicine}', result.data.medicineName)
        .replace('{batch}', result.data.batchNumber)
        .replace('{after}', String(result.data.quantityAfter)),
    );
  }

  return (
    <Modal
      title={(dispose ? c.disposeTitle : c.writeOffTitle).replace('{batch}', batch.batchNumber)}
      onClose={onClose}
      form
      footer={
        <FormActions end>
          <Button type="button" variant="outline" onClick={onClose}>
            {c.cancel}
          </Button>
          <Button type="button" onClick={() => void onSave()} disabled={busy}>
            {busy ? c.working : dispose ? c.confirmDispose : c.confirmWriteOff}
          </Button>
        </FormActions>
      }
    >
      <div className="section-stack">
        <p className="type-label">
          <span className="type-label-strong">{batch.medicineName}</span>{' '}
          {c.onHand.replace('{text}', breakdownText(batch.breakdown, batch))}
        </p>
        <FormGrid>
          <InputField
            label={c.units}
            hint={dispose ? c.disposeAll : c.unitsHint}
            inputMode="numeric"
            value={units}
            maxLength={7}
            onChange={(event) => {
              setUnits(event.target.value);
              touch();
            }}
          />
          <div className="form-span">
            <TextareaField
              label={dispose ? c.reasonOptional : c.reason}
              value={reason}
              maxLength={300}
              rows={2}
              onChange={(event) => {
                setReason(event.target.value);
                touch();
              }}
            />
          </div>
        </FormGrid>
        {message ? <Alert tone="danger">{message}</Alert> : null}
      </div>
    </Modal>
  );
}
