'use client';

import { useEffect, useRef, useState } from 'react';
import { StockPicker } from '@/components/pharmacy/stock-picker';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FormActions, FormGrid, ItemCell, ItemGrid, ItemRow } from '@/components/ui/form-blocks';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import { newIdempotencyKey } from '@/lib/opd/client';
import { actionErrorMessage } from '@/lib/pharmacy/actions-errors';
import { createReturn, getReturn, listReturns } from '@/lib/pharmacy/actions-client';
import type { Paged, ReturnDetail, ReturnSummary } from '@/lib/pharmacy/actions-types';
import { listBatches } from '@/lib/pharmacy/stock-client';
import { breakdownText, dateText } from '@/lib/pharmacy/stock-format';
import type { BatchRow } from '@/lib/pharmacy/stock-types';
import { listSuppliers } from '@/lib/pharmacy/supplier-client';
import type { SupplierRow } from '@/lib/pharmacy/supplier-types';
import { NewIcon, PageActions } from '@/components/pharmacy/page-actions';
import { Panel } from '@/components/ui/panel';

const copy = staffCopy.pharmacy.actions.returns;
const paging = staffCopy.pagination;
const none = staffCopy.pharmacy.actions.none;
const WHOLE = /^\d{1,7}$/;

/** Supplier returns of this branch: a list, the details of one, and a form that returns batches with a reason each. */
export function StockReturnsPanel({ onChanged }: { onChanged: () => void }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<ReturnSummary> | null>(null);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listReturns(page).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setData(result.data);
        setError(false);
      } else {
        setError(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [page, tick]);

  const totalPages = data ? Math.max(Math.ceil(data.total / data.pageSize), 1) : 1;
  const columns: DataTableColumn<ReturnSummary>[] = [
    {
      id: 'when',
      header: copy.columns.when,
      cell: (r) => formatDateTime(r.createdAt),
      nowrap: true,
    },
    { id: 'supplier', header: copy.columns.supplier, cell: (r) => r.supplier.name ?? none },
    {
      id: 'credit',
      header: copy.columns.credit,
      cell: (r) => r.creditNoteNo ?? none,
      hideOnPhone: true,
    },
    {
      id: 'lines',
      header: copy.columns.batches,
      cell: (r) => r.lineCount,
      nowrap: true,
      hideOnPhone: true,
    },
    { id: 'units', header: copy.columns.units, cell: (r) => r.unitsReturned, nowrap: true },
    {
      id: 'open',
      header: copy.columns.open,
      cell: (r) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-haspopup="dialog"
          onClick={() => setOpenId(r.id)}
        >
          {copy.open}
        </Button>
      ),
    },
  ];

  return (
    <Panel title={staffCopy.pharmacy.actions.sections.returns ?? ''} table>
      <PageActions>
        <Button type="button" aria-haspopup="dialog" onClick={() => setCreating(true)}>
          <NewIcon />
          {copy.newButton}
        </Button>
      </PageActions>
      <div className="ph-panel-body">
        {error && !data ? (
          <ErrorState
            message={staffCopy.pharmacy.actions.loadError}
            onRetry={() => setTick((n) => n + 1)}
          />
        ) : !data ? (
          <p className="type-label text-muted-foreground">{staffCopy.pharmacy.actions.loading}</p>
        ) : data.items.length === 0 ? (
          <p className="type-label text-muted-foreground">{copy.empty}</p>
        ) : (
          <DataTable
            columns={columns}
            rows={data.items}
            ariaLabel={staffCopy.pharmacy.actions.sections.returns}
            stackOnPhone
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
        {creating ? (
          <NewReturnModal
            onClose={() => setCreating(false)}
            onSaved={(id) => {
              setCreating(false);
              setTick((n) => n + 1);
              onChanged();
              setOpenId(id);
            }}
          />
        ) : null}
        {openId ? <ReturnModal id={openId} onClose={() => setOpenId(null)} /> : null}
      </div>
    </Panel>
  );
}

type Draft = { key: string; batch: BatchRow; units: string; reason: string };

function NewReturnModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const f = copy.form;
  const [suppliers, setSuppliers] = useState<SupplierRow[] | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [credit, setCredit] = useState('');
  const [note, setNote] = useState('');
  const [items, setItems] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const keyRef = useRef(newIdempotencyKey());
  const touch = () => {
    keyRef.current = newIdempotencyKey();
  };

  useEffect(() => {
    void listSuppliers({ q: '', active: 'true', page: 1 }).then((r) =>
      setSuppliers(r.ok ? r.data.items : []),
    );
  }, []);

  const searchBatches = async (q: string): Promise<BatchRow[]> => {
    const result = await listBatches({ q, filter: 'all', page: 1 });
    return result.ok ? result.data.items.filter((b) => b.quantityUnits > 0) : [];
  };
  const update = (key: string, patch: Partial<Draft>) => {
    touch();
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  };

  async function onSave() {
    if (!supplierId) return setMessage(f.needSupplier);
    if (items.length === 0) return setMessage(f.needItem);
    if (items.some((i) => !WHOLE.test(i.units.trim()) || Number(i.units) < 1)) {
      return setMessage(f.needUnits);
    }
    if (items.some((i) => i.reason.trim() === '')) return setMessage(f.needReason);
    setBusy(true);
    setMessage(null);
    const result = await createReturn({
      supplierId,
      creditNoteNo: credit,
      note,
      idempotencyKey: keyRef.current,
      lines: items.map((i) => ({
        batchId: i.batch.id,
        quantityUnits: Number(i.units),
        reason: i.reason.trim(),
      })),
    });
    setBusy(false);
    if (!result.ok) return setMessage(actionErrorMessage(result));
    onSaved(result.data.id);
  }

  return (
    <Modal
      wide
      title={f.title}
      onClose={onClose}
      form
      footer={
        <FormActions end>
          <Button type="button" variant="outline" onClick={onClose}>
            {f.cancel}
          </Button>
          <Button type="button" onClick={() => void onSave()} disabled={busy}>
            {busy ? f.saving : f.save}
          </Button>
        </FormActions>
      }
    >
      <div className="section-stack">
        <p className="type-small text-muted-foreground">{f.intro}</p>
        <FormGrid>
          <SelectField
            label={f.supplier}
            value={supplierId}
            onChange={(event) => {
              setSupplierId(event.target.value);
              touch();
            }}
          >
            <option value="">{f.supplierPlaceholder}</option>
            {(suppliers ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
          <InputField
            label={f.credit}
            value={credit}
            maxLength={60}
            onChange={(event) => {
              setCredit(event.target.value);
              touch();
            }}
          />
          <div className="form-span">
            <InputField
              label={f.note}
              value={note}
              maxLength={300}
              onChange={(event) => {
                setNote(event.target.value);
                touch();
              }}
            />
          </div>
          <div className="form-span">
            <StockPicker<BatchRow>
              label={f.batchSearch}
              placeholder={f.batchPlaceholder}
              noneText={f.batchNone}
              search={searchBatches}
              render={(b) => (
                <>
                  <span className="type-label-strong">{b.medicineName}</span>{' '}
                  <span className="type-small text-muted-foreground">
                    {b.batchNumber} · {breakdownText(b.breakdown, b)}
                  </span>
                </>
              )}
              onPick={(b) => {
                if (items.some((i) => i.batch.id === b.id)) return;
                touch();
                setItems((list) => [
                  ...list,
                  { key: newIdempotencyKey(), batch: b, units: '', reason: '' },
                ]);
              }}
            />
          </div>
        </FormGrid>
        {items.length === 0 ? (
          <p className="type-small text-muted-foreground">{f.noItems}</p>
        ) : (
          <ItemGrid
            label={f.itemsLabel}
            columns={[
              { id: 'medicine', label: f.medicine, width: 'minmax(12rem, 3fr)' },
              { id: 'units', label: f.units, width: '7rem', align: 'end' },
              { id: 'reason', label: f.reason, width: 'minmax(10rem, 3fr)' },
              { id: 'remove', label: f.remove, width: '6rem', hiddenLabel: true },
            ]}
          >
            {items.map((item) => (
              <ItemRow key={item.key} testId="return-item-row">
                <ItemCell label={f.medicine}>
                  <span className="type-label-strong">
                    {item.batch.medicineName}, {item.batch.batchNumber}
                  </span>
                </ItemCell>
                <ItemCell label={f.units} align="end">
                  <InputField
                    label={f.units}
                    hideLabel
                    inputMode="numeric"
                    value={item.units}
                    maxLength={7}
                    onChange={(event) => update(item.key, { units: event.target.value })}
                  />
                </ItemCell>
                <ItemCell label={f.reason}>
                  <InputField
                    label={f.reason}
                    hideLabel
                    value={item.reason}
                    maxLength={300}
                    onChange={(event) => update(item.key, { reason: event.target.value })}
                  />
                </ItemCell>
                <ItemCell label={f.remove}>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      touch();
                      setItems((list) => list.filter((i) => i.key !== item.key));
                    }}
                  >
                    {f.remove}
                  </Button>
                </ItemCell>
              </ItemRow>
            ))}
          </ItemGrid>
        )}
        {message ? <Alert tone="danger">{message}</Alert> : null}
      </div>
    </Modal>
  );
}

function ReturnModal({ id, onClose }: { id: string; onClose: () => void }) {
  const d = copy.detail;
  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getReturn(id).then((result) => {
      if (cancelled) return;
      if (result.ok) setDetail(result.data);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <Modal
      wide
      title={d.title.replace('{supplier}', detail?.supplier.name ?? '…')}
      onClose={onClose}
      form
    >
      {failed ? (
        <Alert tone="danger">{staffCopy.pharmacy.actions.loadError}</Alert>
      ) : !detail ? (
        <p className="type-label text-muted-foreground">{staffCopy.pharmacy.actions.loading}</p>
      ) : (
        <div className="section-stack">
          <p className="type-small text-muted-foreground">
            {formatDateTime(detail.createdAt)} · {d.credit}: {detail.creditNoteNo ?? none}
            {detail.note ? ` · ${d.note}: ${detail.note}` : ''}
          </p>
          <DataTable
            ariaLabel={d.title.replace('{supplier}', detail.supplier.name ?? '')}
            rows={detail.lines}
            stackOnPhone
            columns={[
              {
                id: 'medicine',
                header: d.columns.medicine,
                cell: (l) => l.medicineName ?? none,
              },
              {
                id: 'batch',
                header: d.columns.batch,
                cell: (l) => (
                  <>
                    {l.batchNumber ?? none}
                    {l.expiryDate ? ` · ${dateText(l.expiryDate)}` : ''}
                  </>
                ),
              },
              {
                id: 'units',
                header: d.columns.units,
                cell: (l) => (l.returned ? breakdownText(l.returned, l) : l.quantityUnits),
              },
              { id: 'reason', header: d.columns.reason, cell: (l) => l.reason },
            ]}
          />
          <div className="ph-dialog-foot">
            <Button type="button" variant="outline" onClick={onClose}>
              {d.close}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
