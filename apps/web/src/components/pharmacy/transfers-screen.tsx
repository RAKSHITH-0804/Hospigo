'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { StockPicker } from '@/components/pharmacy/stock-picker';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { FormActions, FormGrid, ItemCell, ItemGrid, ItemRow } from '@/components/ui/form-blocks';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import { newIdempotencyKey } from '@/lib/opd/client';
import { listMedicines } from '@/lib/pharmacy/client';
import type { PickedMedicine } from '@/lib/pharmacy/receive-draft';
import { breakdownText, dateText, entryUnitWord, entryUnitsFor } from '@/lib/pharmacy/stock-format';
import { transferErrorMessage } from '@/lib/pharmacy/transfer-errors';
import {
  getTransfer,
  listDestinations,
  listNotices,
  listTransfers,
  markNoticeRead,
  receiveTransfer,
  sendTransfer,
} from '@/lib/pharmacy/transfer-client';
import type {
  PharmacyNotice,
  TransferBox,
  TransferDetail,
  TransferEntryUnit,
  TransferLine,
  TransferList,
  TransferStatus,
  TransferSummary,
} from '@/lib/pharmacy/transfer-types';
import { NewIcon, PageActions } from '@/components/pharmacy/page-actions';
import { Panel } from '@/components/ui/panel';

const copy = staffCopy.pharmacy.transfers;
const paging = staffCopy.pagination;
const BOXES: TransferBox[] = ['all', 'out', 'in'];
const VARIANT: Record<TransferStatus, BadgeVariant> = {
  IN_TRANSIT: 'info',
  RECEIVED: 'success',
  RECEIVED_WITH_DIFFERENCE: 'warning',
};
const WHOLE = /^\d{1,7}$/;

/**
 * Pharmacy, Transfers: stock sent to another branch (In Transit until that branch confirms) and what is coming
 * here. Sending and confirming need pharmacy.stock.adjust; the API decides every permission and every number.
 */
export function TransfersScreen({ activeBranchId }: { activeBranchId: string }) {
  const [box, setBox] = useState<TransferBox>('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<TransferList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [notices, setNotices] = useState<PharmacyNotice[]>([]);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listTransfers({ box, page }).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setData(result.data);
        setError(null);
      } else {
        setError(transferErrorMessage(result));
      }
    });
    void listNotices().then((result) => {
      if (!cancelled && result.ok) {
        // the other kinds of notice belong to the Stock changes tab
        setNotices(result.data.items.filter((n) => n.kind === 'TRANSFER_DIFFERENCE'));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [box, page, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const totalPages = data ? Math.max(Math.ceil(data.total / data.pageSize), 1) : 1;

  async function onRead(id: string) {
    const result = await markNoticeRead(id);
    if (result.ok && alive.current) setNotices((list) => list.filter((n) => n.id !== id));
  }

  const columns: DataTableColumn<TransferSummary>[] = [
    { id: 'when', header: copy.columns.when, cell: (r) => formatDateTime(r.sentAt), nowrap: true },
    {
      id: 'route',
      header: copy.columns.route,
      cell: (r) =>
        copy.route
          .replace('{from}', r.fromBranch.name ?? copy.none)
          .replace('{to}', r.toBranch.name ?? copy.none),
    },
    {
      id: 'lines',
      header: copy.columns.medicines,
      cell: (r) => r.lineCount,
      nowrap: true,
      hideOnPhone: true,
    },
    {
      id: 'units',
      header: copy.columns.units,
      cell: (r) => (r.unitsReceived === null ? r.unitsSent : `${r.unitsReceived} / ${r.unitsSent}`),
      nowrap: true,
      hideOnPhone: true,
    },
    {
      id: 'status',
      header: copy.columns.status,
      cell: (r) => <Badge variant={VARIANT[r.status]}>{copy.status[r.status]}</Badge>,
    },
    {
      id: 'open',
      header: copy.open,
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
    <Panel title={copy.title} hint={copy.description} table>
      <PageActions>
        <Button type="button" aria-haspopup="dialog" onClick={() => setCreating(true)}>
          <NewIcon />
          {copy.newButton}
        </Button>
      </PageActions>
      <div className="ph-panel-body">
        {notices.map((n) => (
          <Alert key={n.id} tone="warning" title={copy.notices.title}>
            <span>
              {(copy.notices[n.kind] ?? '')
                .replace('{lines}', String(n.details.linesShort ?? 0))
                .replace('{units}', String(n.details.unitsShort ?? 0))}
            </span>{' '}
            {n.referenceId ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setOpenId(n.referenceId)}
              >
                {copy.notices.open}
              </Button>
            ) : null}{' '}
            <Button type="button" size="sm" variant="outline" onClick={() => void onRead(n.id)}>
              {copy.notices.markRead}
            </Button>
          </Alert>
        ))}
        <FilterTabs
          label={copy.boxLabel}
          items={BOXES.map((value) => ({ value, label: copy.boxes[value] ?? value }))}
          value={box}
          onChange={(value) => {
            setBox(value as TransferBox);
            setPage(1);
          }}
        />
        {error && !data ? (
          <ErrorState message={error} onRetry={reload} />
        ) : !data ? (
          <p className="type-label text-muted-foreground">{copy.loading}</p>
        ) : data.items.length === 0 ? (
          <p className="type-label text-muted-foreground">{copy.empty}</p>
        ) : (
          <DataTable columns={columns} rows={data.items} ariaLabel={copy.title} stackOnPhone />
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
          <NewTransferModal
            onClose={() => setCreating(false)}
            onSent={(id) => {
              setCreating(false);
              reload();
              setOpenId(id);
            }}
          />
        ) : null}
        {openId ? (
          <TransferModal
            id={openId}
            activeBranchId={activeBranchId}
            onClose={() => setOpenId(null)}
            onChanged={reload}
          />
        ) : null}
      </div>
    </Panel>
  );
}

type Draft = { key: string; medicine: PickedMedicine; unit: TransferEntryUnit; quantity: string };

function NewTransferModal({
  onClose,
  onSent,
}: {
  onClose: () => void;
  onSent: (id: string) => void;
}) {
  const f = copy.form;
  const [branches, setBranches] = useState<Array<{ id: string; name: string }> | null>(null);
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [items, setItems] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // one key per request: any change of the request gets a new key, a retry of the same request keeps it
  const keyRef = useRef(newIdempotencyKey());
  const touch = () => {
    keyRef.current = newIdempotencyKey();
  };

  useEffect(() => {
    void listDestinations().then((r) => setBranches(r.ok ? r.data.items : []));
  }, []);

  const searchMedicines = async (q: string): Promise<PickedMedicine[]> => {
    const result = await listMedicines({
      q,
      active: 'true',
      schedule: '',
      branchEnabled: '',
      branchId: '',
      page: 1,
    });
    return result.ok
      ? result.data.items.map((m) => ({
          id: m.id,
          code: m.code,
          name: m.name,
          active: m.active,
          unit: m.unit,
          packUnit: m.packUnit,
          packsPerBox: m.packsPerBox,
          unitsPerPack: m.unitsPerPack,
        }))
      : [];
  };

  async function onSend() {
    if (!to) return setMessage(f.needBranch);
    if (items.length === 0) return setMessage(f.needItem);
    if (items.some((i) => !WHOLE.test(i.quantity.trim()) || Number(i.quantity) < 1)) {
      return setMessage(f.needQuantity);
    }
    setBusy(true);
    setMessage(null);
    const result = await sendTransfer({
      toBranchId: to,
      note,
      idempotencyKey: keyRef.current,
      lines: items.map((i) => ({
        medicineId: i.medicine.id,
        enteredUnit: i.unit,
        enteredQuantity: Number(i.quantity),
      })),
    });
    setBusy(false);
    if (!result.ok) return setMessage(transferErrorMessage(result));
    onSent(result.data.id);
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
          <Button type="button" onClick={() => void onSend()} disabled={busy}>
            {busy ? f.sending : f.send}
          </Button>
        </FormActions>
      }
    >
      <div className="section-stack">
        <p className="type-small text-muted-foreground">{f.intro}</p>
        <FormGrid>
          {branches !== null && branches.length === 0 ? (
            <div className="form-span">
              <Alert tone="warning">{f.toNone}</Alert>
            </div>
          ) : (
            <SelectField
              label={f.to}
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
                touch();
              }}
            >
              <option value="">{f.toPlaceholder}</option>
              {(branches ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </SelectField>
          )}
          <InputField
            label={f.note}
            value={note}
            maxLength={300}
            onChange={(event) => {
              setNote(event.target.value);
              touch();
            }}
          />
          <div className="form-span">
            <StockPicker<PickedMedicine>
              label={f.medicineSearch}
              placeholder={f.medicinePlaceholder}
              noneText={f.medicineNone}
              search={searchMedicines}
              render={(m) => (
                <>
                  <span className="type-label-strong">{m.name}</span>{' '}
                  <span className="type-small text-muted-foreground">{m.code}</span>
                </>
              )}
              onPick={(m) => {
                if (items.some((i) => i.medicine.id === m.id)) return;
                touch();
                setItems((list) => [
                  ...list,
                  {
                    key: newIdempotencyKey(),
                    medicine: m,
                    unit: entryUnitsFor(m)[0] ?? 'PACK',
                    quantity: '',
                  },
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
              { id: 'unit', label: f.unit, width: 'minmax(8rem, 1.2fr)' },
              { id: 'quantity', label: f.quantity, width: '7rem', align: 'end' },
              { id: 'remove', label: f.remove, width: '6rem', hiddenLabel: true },
            ]}
          >
            {items.map((item) => (
              <ItemRow key={item.key} testId="transfer-item-row">
                <ItemCell label={f.medicine}>
                  <span className="type-label-strong">{item.medicine.name}</span>
                </ItemCell>
                <ItemCell label={f.unit}>
                  <SelectField
                    label={f.unit}
                    hideLabel
                    value={item.unit}
                    onChange={(event) => {
                      touch();
                      setItems((list) =>
                        list.map((i) =>
                          i.key === item.key
                            ? { ...i, unit: event.target.value as TransferEntryUnit }
                            : i,
                        ),
                      );
                    }}
                  >
                    {entryUnitsFor(item.medicine).map((level) => (
                      <option key={level} value={level}>
                        {entryUnitWord(level, item.medicine)}
                      </option>
                    ))}
                  </SelectField>
                </ItemCell>
                <ItemCell label={f.quantity} align="end">
                  <InputField
                    label={f.quantity}
                    hideLabel
                    inputMode="numeric"
                    value={item.quantity}
                    maxLength={7}
                    onChange={(event) => {
                      touch();
                      setItems((list) =>
                        list.map((i) =>
                          i.key === item.key ? { ...i, quantity: event.target.value } : i,
                        ),
                      );
                    }}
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

function TransferModal({
  id,
  activeBranchId,
  onClose,
  onChanged,
}: {
  id: string;
  activeBranchId: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const d = copy.detail;
  const [detail, setDetail] = useState<TransferDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void getTransfer(id).then((result) => {
      if (result.ok) {
        setDetail(result.data);
        setTyped(Object.fromEntries(result.data.lines.map((l) => [l.id, String(l.quantitySent)])));
      } else {
        setError(transferErrorMessage(result));
      }
    });
  }, [id]);

  async function onConfirm() {
    if (!detail) return;
    const lines = detail.lines.map((l) => ({
      lineId: l.id,
      text: (typed[l.id] ?? '').trim(),
      sent: l.quantitySent,
    }));
    if (lines.some((l) => !WHOLE.test(l.text) || Number(l.text) > l.sent)) {
      return setMessage(d.invalidQuantity);
    }
    setBusy(true);
    setMessage(null);
    const result = await receiveTransfer(
      id,
      lines.map((l) => ({ lineId: l.lineId, quantityReceived: Number(l.text) })),
    );
    setBusy(false);
    if (!result.ok) return setMessage(transferErrorMessage(result));
    setDetail(result.data);
    onChanged();
  }

  const incoming = detail !== null && detail.toBranch.id === activeBranchId;
  const columns: DataTableColumn<TransferLine>[] = detail
    ? [
        {
          id: 'medicine',
          header: d.columns.medicine,
          cell: (l) => (
            <div className="flex flex-col">
              <span className="type-label-strong">{l.medicineName ?? copy.none}</span>
              <span className="type-small text-muted-foreground">{l.medicineCode ?? ''}</span>
            </div>
          ),
        },
        {
          id: 'batch',
          header: d.columns.batch,
          cell: (l) => l.batchNumber,
          nowrap: true,
          hideOnPhone: true,
        },
        {
          id: 'expiry',
          header: d.columns.expiry,
          cell: (l) => dateText(l.expiryDate),
          nowrap: true,
          hideOnPhone: true,
        },
        {
          id: 'sent',
          header: d.columns.sent,
          cell: (l) => breakdownText(l.sent, l),
        },
        {
          id: 'received',
          header: d.columns.received,
          cell: (l) =>
            l.received !== null ? (
              <span>
                {breakdownText(l.received, l)}
                {l.shortBy ? (
                  <span className="type-small text-destructive">
                    {' '}
                    ({d.shortBy.replace('{n}', String(l.shortBy))})
                  </span>
                ) : null}
              </span>
            ) : incoming && detail.status === 'IN_TRANSIT' ? (
              <InputField
                label={`${d.arrived}: ${l.medicineName ?? ''} ${l.batchNumber}`}
                hideLabel
                inputMode="numeric"
                value={typed[l.id] ?? ''}
                maxLength={7}
                onChange={(event) => setTyped((t) => ({ ...t, [l.id]: event.target.value }))}
              />
            ) : (
              copy.none
            ),
        },
      ]
    : [];

  const title = detail
    ? incoming
      ? d.titleIn.replace('{from}', detail.fromBranch.name ?? copy.none)
      : d.title.replace('{to}', detail.toBranch.name ?? copy.none)
    : copy.title;

  return (
    <Modal wide title={title} onClose={onClose} form>
      {error ? (
        <ErrorState message={error} onRetry={() => setError(null)} />
      ) : !detail ? (
        <p className="type-label text-muted-foreground">{copy.loading}</p>
      ) : (
        <div className="section-stack">
          <div className="cluster">
            <Badge variant={VARIANT[detail.status]}>{copy.status[detail.status]}</Badge>
            <span className="type-small text-muted-foreground">
              {d.sent}: {formatDateTime(detail.sentAt)}
              {detail.receivedAt ? ` · ${d.received}: ${formatDateTime(detail.receivedAt)}` : ''}
            </span>
          </div>
          {detail.note ? (
            <p className="type-small">
              <span className="type-label-strong">{d.note}: </span>
              {detail.note}
            </p>
          ) : null}
          <DataTable columns={columns} rows={detail.lines} ariaLabel={title} stackOnPhone />
          {detail.status === 'IN_TRANSIT' ? (
            incoming ? (
              <p className="type-small text-muted-foreground">
                <span className="type-label-strong">{d.confirmTitle}. </span>
                {d.confirmHint}
              </p>
            ) : (
              <p className="type-small text-muted-foreground">{d.waiting}</p>
            )
          ) : null}
          {message ? <Alert tone="danger">{message}</Alert> : null}
          <div className="ph-dialog-foot">
            <Button type="button" variant="outline" onClick={onClose}>
              {d.close}
            </Button>
            {incoming && detail.status === 'IN_TRANSIT' ? (
              <Button type="button" onClick={() => void onConfirm()} disabled={busy}>
                {busy ? d.confirming : d.confirm}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </Modal>
  );
}
