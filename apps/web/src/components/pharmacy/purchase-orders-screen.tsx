'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChangeInSettings } from '@/components/pharmacy/settings/change-in-settings';
import { StockPicker } from '@/components/pharmacy/stock-picker';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { FormActions, FormGrid, ItemCell, ItemGrid, ItemRow } from '@/components/ui/form-blocks';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { formatPaise, paiseToRupeesText, parseRupeesToPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import { newIdempotencyKey } from '@/lib/opd/client';
import { listMedicines } from '@/lib/pharmacy/client';
import {
  changeOrder,
  createOrder,
  getOrder,
  getOrderSettings,
  getPriceHistory,
  listOrders,
  orderAction,
  receiveAgainstOrder,
} from '@/lib/pharmacy/po-client';
import { poErrorMessage } from '@/lib/pharmacy/po-errors';
import type {
  PoAction,
  PoDetail,
  PoEntryUnit,
  PoLine,
  PoList,
  PoStatus,
  PoSummary,
  PriceHistory,
} from '@/lib/pharmacy/po-types';
import type { PickedMedicine } from '@/lib/pharmacy/receive-draft';
import { breakdownText, dateText, entryUnitWord, entryUnitsFor } from '@/lib/pharmacy/stock-format';
import { listOverview } from '@/lib/pharmacy/stock-client';
import { listSuppliers } from '@/lib/pharmacy/supplier-client';
import type { SupplierRow } from '@/lib/pharmacy/supplier-types';
import { NewIcon, PageActions } from '@/components/pharmacy/page-actions';
import { Panel } from '@/components/ui/panel';

const copy = staffCopy.pharmacy.orders;
const paging = staffCopy.pagination;
const STATUSES: Array<PoStatus | 'ALL'> = [
  'ALL',
  'DRAFT',
  'PENDING_APPROVAL',
  'SENT',
  'PART_RECEIVED',
  'RECEIVED',
  'CANCELLED',
];
const VARIANT: Record<PoStatus, BadgeVariant> = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'warning',
  SENT: 'info',
  PART_RECEIVED: 'warning',
  RECEIVED: 'success',
  CANCELLED: 'neutral',
};
const WHOLE = /^\d{1,7}$/;
/** The most pages of the low-stock list read for "Add all low-stock medicines". */
const LOW_STOCK_PAGES = 8;

/**
 * Pharmacy, Purchase orders: the orders of this branch, a form to make one (with a button that fills it from the
 * low-stock list), the order window (send, approve, cancel, close, print, receive a delivery, price history) and,
 * for people who may change the pharmacy settings, the two order settings. The API decides every permission,
 * every status move and every number.
 */
export function PurchaseOrdersScreen({
  canApprove,
  canSettings,
}: {
  canApprove: boolean;
  canSettings: boolean;
}) {
  const [status, setStatus] = useState<PoStatus | 'ALL'>('ALL');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PoList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ order: PoDetail | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(
      () => {
        void listOrders({ status, q: q.trim(), page }).then((result) => {
          if (cancelled) return;
          if (result.ok) {
            setData(result.data);
            setError(null);
          } else {
            setError(poErrorMessage(result));
          }
        });
      },
      q ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [status, q, page, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const totalPages = data ? Math.max(Math.ceil(data.total / data.pageSize), 1) : 1;

  const columns: DataTableColumn<PoSummary>[] = [
    { id: 'number', header: copy.columns.number, cell: (r) => r.number, nowrap: true },
    { id: 'supplier', header: copy.columns.supplier, cell: (r) => r.supplier.name ?? copy.none },
    {
      id: 'created',
      header: copy.columns.created,
      cell: (r) => formatDateTime(r.createdAt),
      nowrap: true,
      hideOnPhone: true,
    },
    {
      id: 'items',
      header: copy.columns.items,
      cell: (r) => r.lineCount,
      nowrap: true,
      hideOnPhone: true,
    },
    {
      id: 'received',
      header: copy.columns.received,
      cell: (r) => `${r.receivedUnits} / ${r.orderedUnits}`,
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
    <Panel
      title={copy.title}
      hint={copy.description}
      table
      action={
        <div className="ph-tools">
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
        </div>
      }
    >
      <PageActions>
        <Button type="button" aria-haspopup="dialog" onClick={() => setForm({ order: null })}>
          <NewIcon />
          {copy.newButton}
        </Button>
      </PageActions>
      <div className="ph-panel-body">
        <FilterTabs
          label={copy.statusLabel}
          items={STATUSES.map((value) => ({
            value,
            label: value === 'ALL' ? copy.statusAll : (copy.status[value] ?? value),
          }))}
          value={status}
          onChange={(value) => {
            setStatus(value as PoStatus | 'ALL');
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
        {canSettings ? <ChangeInSettings section="pharmacy-orders" /> : null}
        {form ? (
          <OrderFormModal
            order={form.order}
            onClose={() => setForm(null)}
            onSaved={(id) => {
              setForm(null);
              reload();
              setOpenId(id);
            }}
          />
        ) : null}
        {openId ? (
          <OrderModal
            id={openId}
            canApprove={canApprove}
            onClose={() => setOpenId(null)}
            onChanged={reload}
            onEdit={(order) => {
              setOpenId(null);
              setForm({ order });
            }}
          />
        ) : null}
      </div>
    </Panel>
  );
}

type Draft = {
  key: string;
  lineId?: string;
  medicine: PickedMedicine;
  unit: PoEntryUnit;
  quantity: string;
  price: string;
};

const structureOf = (l: PoLine): PickedMedicine => ({
  id: l.medicineId,
  code: l.medicineCode ?? '',
  name: l.medicineName ?? '',
  active: true,
  unit: l.unit,
  packUnit: l.packUnit,
  packsPerBox: l.packsPerBox,
  unitsPerPack: l.unitsPerPack,
});

function OrderFormModal({
  order,
  onClose,
  onSaved,
}: {
  order: PoDetail | null;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const f = copy.form;
  const [supplier, setSupplier] = useState<{ id: string; name: string } | null>(
    order ? { id: order.supplier.id, name: order.supplier.name ?? '' } : null,
  );
  const [note, setNote] = useState(order?.note ?? '');
  const [expected, setExpected] = useState(order?.expectedDate ?? '');
  const [items, setItems] = useState<Draft[]>(
    (order?.lines ?? []).map((l) => ({
      key: l.id,
      lineId: l.id,
      medicine: structureOf(l),
      unit: l.enteredUnit,
      quantity: String(l.enteredQuantity),
      price: l.expectedPricePaise === null ? '' : paiseToRupeesText(l.expectedPricePaise),
    })),
  );
  const [busy, setBusy] = useState(false);
  const createKeyRef = useRef({ fingerprint: '', key: newIdempotencyKey() });
  const [lowBusy, setLowBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'danger' | 'info'; text: string } | null>(null);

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
  const searchSuppliers = async (q: string): Promise<SupplierRow[]> => {
    const result = await listSuppliers({ q, active: 'true', page: 1 });
    return result.ok ? result.data.items : [];
  };

  const addMedicine = (m: PickedMedicine) =>
    setItems((list) =>
      list.some((i) => i.medicine.id === m.id)
        ? list
        : [
            ...list,
            {
              key: newIdempotencyKey(),
              medicine: m,
              unit: entryUnitsFor(m)[0] ?? 'PACK',
              quantity: '',
              price: '',
            },
          ],
    );

  /** Fills the form from the low-stock list. The quantities are left empty for the person to type. */
  async function onAddLow() {
    setLowBusy(true);
    setMessage(null);
    const found: PickedMedicine[] = [];
    for (let page = 1; page <= LOW_STOCK_PAGES; page += 1) {
      const result = await listOverview({ q: '', filter: 'low', page });
      if (!result.ok) {
        setLowBusy(false);
        return setMessage({ tone: 'danger', text: f.lowLoadError });
      }
      for (const r of result.data.items) {
        if (r.active) {
          found.push({
            id: r.medicineId,
            code: r.code,
            name: r.name,
            active: r.active,
            unit: r.unit,
            packUnit: r.packUnit,
            packsPerBox: r.packsPerBox,
            unitsPerPack: r.unitsPerPack,
          });
        }
      }
      if (page * result.data.pageSize >= result.data.total) break;
    }
    setLowBusy(false);
    if (found.length === 0) return setMessage({ tone: 'info', text: f.lowNone });
    let added = 0;
    setItems((list) => {
      const have = new Set(list.map((i) => i.medicine.id));
      const fresh = found.filter((m) => !have.has(m.id));
      added = fresh.length;
      return [
        ...list,
        ...fresh.map((m) => ({
          key: newIdempotencyKey(),
          medicine: m,
          unit: entryUnitsFor(m)[0] ?? ('PACK' as PoEntryUnit),
          quantity: '',
          price: '',
        })),
      ];
    });
    setMessage({ tone: 'info', text: f.lowAdded.replace('{n}', String(found.length)) });
    void added;
  }

  async function onSave() {
    if (!supplier) return setMessage({ tone: 'danger', text: f.needSupplier });
    if (items.length === 0) return setMessage({ tone: 'danger', text: f.needItem });
    if (items.some((i) => !WHOLE.test(i.quantity.trim()) || Number(i.quantity) < 1)) {
      return setMessage({ tone: 'danger', text: f.needQuantity });
    }
    const lines = [];
    for (const i of items) {
      const priceText = i.price.trim();
      const price = priceText === '' ? undefined : parseRupeesToPaise(priceText);
      if (price === null) return setMessage({ tone: 'danger', text: f.badPrice });
      lines.push({
        ...(i.lineId ? { lineId: i.lineId } : {}),
        medicineId: i.medicine.id,
        enteredUnit: i.unit,
        enteredQuantity: Number(i.quantity),
        ...(price === undefined ? {} : { expectedPricePaise: price }),
      });
    }
    setBusy(true);
    setMessage(null);
    const body = {
      supplierId: supplier.id,
      ...(note.trim() ? { note: note.trim() } : {}),
      expectedDate: expected.trim() === '' ? null : expected.trim(),
      lines,
    };
    // a retry of the very same request keeps its key (no second order); a changed request gets a new one
    const fingerprint = JSON.stringify(body);
    if (createKeyRef.current.fingerprint !== fingerprint) {
      createKeyRef.current = { fingerprint, key: newIdempotencyKey() };
    }
    const result = order
      ? await changeOrder(order.id, body)
      : await createOrder(body, createKeyRef.current.key);
    setBusy(false);
    if (!result.ok) return setMessage({ tone: 'danger', text: poErrorMessage(result) });
    onSaved(result.data.id);
  }

  return (
    <Modal
      wide
      title={order ? f.editTitle.replace('{number}', order.number) : f.newTitle}
      onClose={onClose}
      form
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {f.cancel}
          </Button>
          <Button type="button" onClick={() => void onSave()} disabled={busy}>
            {busy ? f.saving : f.save}
          </Button>
        </>
      }
    >
      <div className="section-stack">
        <p className="type-small text-muted-foreground">{f.intro}</p>
        <FormGrid className="ph-two">
          <div className="form-span">
            {supplier ? (
              <FormActions>
                <span className="type-label-strong">
                  {f.supplierChosen.replace('{name}', supplier.name)}
                </span>
                <Button type="button" variant="outline" onClick={() => setSupplier(null)}>
                  {f.supplierChange}
                </Button>
              </FormActions>
            ) : (
              <StockPicker<SupplierRow>
                label={f.supplierSearch}
                placeholder={f.supplierPlaceholder}
                noneText={f.supplierNone}
                search={searchSuppliers}
                render={(s) => (
                  <>
                    <span className="type-label-strong">{s.name}</span>{' '}
                    <span className="type-small text-muted-foreground">{s.code}</span>
                  </>
                )}
                onPick={(s) => setSupplier({ id: s.id, name: s.name })}
              />
            )}
          </div>
          <InputField
            label={f.note}
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
          />
          <InputField
            label={f.expected}
            value={expected}
            maxLength={10}
            placeholder={copy.datePlaceholder}
            onChange={(e) => setExpected(e.target.value)}
          />
        </FormGrid>
        <div className="section-stack">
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
            onPick={addMedicine}
          />
          <FormActions className="po-add-low">
            <Button
              type="button"
              variant="outline"
              onClick={() => void onAddLow()}
              disabled={lowBusy}
            >
              {lowBusy ? f.addingLow : f.addLow}
            </Button>
          </FormActions>
        </div>
        {items.length === 0 ? (
          <p className="type-small text-muted-foreground">{f.noItems}</p>
        ) : (
          <ItemGrid
            label={f.itemsLabel}
            columns={[
              { id: 'medicine', label: f.medicine, width: 'minmax(12rem, 3fr)' },
              { id: 'unit', label: f.unit, width: 'minmax(8rem, 1.2fr)' },
              { id: 'quantity', label: f.quantity, width: '7rem', align: 'end' },
              { id: 'price', label: f.priceShort, width: '9rem', align: 'end' },
              { id: 'remove', label: f.remove, width: '6rem', hiddenLabel: true },
            ]}
          >
            {items.map((item) => (
              <ItemRow key={item.key} testId="po-item-row">
                <ItemCell label={f.medicine}>
                  <span className="type-label-strong">{item.medicine.name}</span>
                </ItemCell>
                <ItemCell label={f.unit}>
                  <SelectField
                    label={f.unit}
                    hideLabel
                    value={item.unit}
                    onChange={(event) =>
                      setItems((list) =>
                        list.map((i) =>
                          i.key === item.key
                            ? { ...i, unit: event.target.value as PoEntryUnit }
                            : i,
                        ),
                      )
                    }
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
                    onChange={(event) =>
                      setItems((list) =>
                        list.map((i) =>
                          i.key === item.key ? { ...i, quantity: event.target.value } : i,
                        ),
                      )
                    }
                  />
                </ItemCell>
                <ItemCell label={f.priceShort} align="end">
                  <InputField
                    label={f.price}
                    hideLabel
                    inputMode="decimal"
                    value={item.price}
                    maxLength={12}
                    onChange={(event) =>
                      setItems((list) =>
                        list.map((i) =>
                          i.key === item.key ? { ...i, price: event.target.value } : i,
                        ),
                      )
                    }
                  />
                </ItemCell>
                <ItemCell label={f.remove}>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}
                  >
                    {f.remove}
                  </Button>
                </ItemCell>
              </ItemRow>
            ))}
          </ItemGrid>
        )}
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      </div>
    </Modal>
  );
}

function OrderModal({
  id,
  canApprove,
  onClose,
  onChanged,
  onEdit,
}: {
  id: string;
  canApprove: boolean;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (order: PoDetail) => void;
}) {
  const d = copy.detail;
  const [order, setOrder] = useState<PoDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'cancel' | 'close' | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [history, setHistory] = useState<string | null>(null);
  const [requiresApproval, setRequiresApproval] = useState(false);

  useEffect(() => {
    void getOrder(id).then((r) => {
      if (r.ok) setOrder(r.data);
      else setError(poErrorMessage(r));
    });
    void getOrderSettings().then((r) => {
      if (r.ok) setRequiresApproval(r.data.poRequiresApproval);
    });
  }, [id]);

  async function run(action: PoAction) {
    setConfirm(null);
    setBusy(true);
    setMessage(null);
    const result = await orderAction(id, action);
    setBusy(false);
    if (!result.ok) return setMessage(poErrorMessage(result));
    setOrder(result.data);
    onChanged();
  }

  const status = order?.status;
  const columns: DataTableColumn<PoLine>[] = order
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
        { id: 'ordered', header: d.columns.ordered, cell: (l) => breakdownText(l.ordered, l) },
        {
          id: 'received',
          header: d.columns.received,
          cell: (l) => breakdownText(l.received, l),
          hideOnPhone: true,
        },
        {
          id: 'remaining',
          header: d.columns.remaining,
          cell: (l) => breakdownText(l.remaining, l),
        },
        {
          id: 'price',
          header: d.columns.price,
          cell: (l) =>
            l.expectedPricePaise === null ? copy.none : formatPaise(l.expectedPricePaise),
          nowrap: true,
          hideOnPhone: true,
        },
        {
          id: 'history',
          header: d.columns.history,
          cell: (l) => (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setHistory(l.medicineId)}
            >
              {d.priceHistory}
            </Button>
          ),
          hideOnPhone: true,
        },
      ]
    : [];

  return (
    <Modal
      wide
      title={order ? d.title.replace('{number}', order.number) : copy.title}
      onClose={onClose}
      form
      footer={
        order && !error ? (
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              {d.close_}
            </Button>
            {status !== 'CANCELLED' ? (
              <a
                className={buttonVariants({ variant: 'outline' })}
                href={`/app/pharmacy/purchase-orders/${encodeURIComponent(order.id)}/print`}
                target="_blank"
                rel="noreferrer"
              >
                {d.print}
              </a>
            ) : null}
            {status === 'DRAFT' || status === 'PENDING_APPROVAL' || status === 'SENT' ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirm('cancel')}
                disabled={busy}
              >
                {d.cancel}
              </Button>
            ) : null}
            {status === 'PART_RECEIVED' ? (
              <Button
                type="button"
                variant="outline"
                className="ph-foot-wrap"
                onClick={() => setConfirm('close')}
                disabled={busy}
              >
                {d.close}
              </Button>
            ) : null}
            {status === 'DRAFT' ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onEdit(order)}
                  disabled={busy}
                >
                  {d.edit}
                </Button>
                <Button type="button" onClick={() => void run('send')} disabled={busy}>
                  {busy ? d.working : requiresApproval ? d.sendForApproval : d.send}
                </Button>
              </>
            ) : null}
            {status === 'PENDING_APPROVAL' && canApprove ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void run('reject')}
                  disabled={busy}
                >
                  {d.reject}
                </Button>
                <Button type="button" onClick={() => void run('approve')} disabled={busy}>
                  {d.approve}
                </Button>
              </>
            ) : null}
            {status === 'SENT' || status === 'PART_RECEIVED' ? (
              <Button type="button" onClick={() => setReceiving(true)} disabled={busy}>
                {d.receive}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {error ? (
        <ErrorState message={error} onRetry={() => setError(null)} />
      ) : !order ? (
        <p className="type-label text-muted-foreground">{copy.loading}</p>
      ) : (
        <div className="section-stack">
          <div className="cluster">
            <Badge variant={VARIANT[order.status]}>{copy.status[order.status]}</Badge>
            <span className="type-small text-muted-foreground">
              {d.supplier}: {order.supplier.name ?? copy.none} · {d.created}:{' '}
              {formatDateTime(order.createdAt)}
              {order.sentAt ? ` · ${d.sent}: ${formatDateTime(order.sentAt)}` : ''}
              {order.expectedDate ? ` · ${d.expected}: ${dateText(order.expectedDate)}` : ''}
            </span>
          </div>
          {order.note ? (
            <p className="type-small">
              <span className="type-label-strong">{d.note}: </span>
              {order.note}
            </p>
          ) : null}
          <DataTable
            columns={columns}
            rows={order.lines}
            stacksBelow="medium"
            ariaLabel={d.title.replace('{number}', order.number)}
            stackOnPhone
          />
          {order.receipts.length > 0 ? (
            <p className="type-small text-muted-foreground">
              {d.receipts}:{' '}
              {order.receipts
                .map((r) => `${r.supplierInvoiceNo} (${dateText(r.receivedDate)})`)
                .join(', ')}
            </p>
          ) : null}
          {status === 'PENDING_APPROVAL' && !canApprove ? (
            <p className="type-small text-muted-foreground">{d.waiting}</p>
          ) : null}
          {message ? <Alert tone="danger">{message}</Alert> : null}
        </div>
      )}
      {confirm && order ? (
        <ConfirmDialog
          title={confirm === 'cancel' ? d.cancel : d.close}
          destructive
          confirmLabel={confirm === 'cancel' ? d.cancel : d.closeConfirm}
          onConfirm={() => void run(confirm)}
          onCancel={() => setConfirm(null)}
        >
          {confirm === 'cancel' ? d.confirmCancel : d.confirmClose}
        </ConfirmDialog>
      ) : null}
      {receiving && order ? (
        <DeliveryModal
          order={order}
          onClose={() => setReceiving(false)}
          onSaved={(next) => {
            setReceiving(false);
            setOrder(next);
            onChanged();
          }}
        />
      ) : null}
      {history ? <PriceHistoryModal medicineId={history} onClose={() => setHistory(null)} /> : null}
    </Modal>
  );
}

type BatchDraft = {
  key: string;
  line: PoLine;
  batch: string;
  expiry: string;
  unit: PoEntryUnit;
  quantity: string;
  free: string;
  price: string;
  mrp: string;
};

/** The index of the last batch row of an order line (the new row goes after it). */
function lastRowOf(rows: readonly BatchDraft[], lineId: string): number {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (rows[i]!.line.id === lineId) return i;
  }
  return -1;
}

function DeliveryModal({
  order,
  onClose,
  onSaved,
}: {
  order: PoDetail;
  onClose: () => void;
  onSaved: (order: PoDetail) => void;
}) {
  const r = copy.receive;
  const open = order.lines.filter((l) => l.remainingUnits > 0);
  const blank = (line: PoLine): BatchDraft => ({
    key: newIdempotencyKey(),
    line,
    batch: '',
    expiry: '',
    unit: line.enteredUnit,
    quantity: '',
    free: '',
    price: line.expectedPricePaise === null ? '' : paiseToRupeesText(line.expectedPricePaise),
    mrp: '',
  });
  const [invoice, setInvoice] = useState('');
  const [date, setDate] = useState('');
  const [rows, setRows] = useState<BatchDraft[]>(open.map(blank));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const keyRef = useRef(newIdempotencyKey());
  const touch = () => {
    keyRef.current = newIdempotencyKey();
  };
  const set = (key: string, patch: Partial<BatchDraft>) => {
    touch();
    setRows((list) => list.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  };

  async function onSave() {
    if (invoice.trim() === '') return setMessage(r.needInvoice);
    const used = rows.filter((x) => x.batch.trim() !== '');
    if (used.length === 0) return setMessage(r.needBatch);
    const lines = [];
    for (const x of used) {
      const price = parseRupeesToPaise(x.price);
      const mrp = parseRupeesToPaise(x.mrp);
      if (
        x.expiry.trim() === '' ||
        !WHOLE.test(x.quantity.trim()) ||
        x.price.trim() === '' ||
        x.mrp.trim() === ''
      ) {
        return setMessage(r.needFields);
      }
      if (price === null || mrp === null || (x.free.trim() !== '' && !WHOLE.test(x.free.trim()))) {
        return setMessage(r.badMoney);
      }
      lines.push({
        poLineId: x.line.id,
        batchNumber: x.batch.trim(),
        expiry: x.expiry.trim(),
        enteredUnit: x.unit,
        enteredQuantity: Number(x.quantity),
        freeQuantity: x.free.trim() === '' ? 0 : Number(x.free),
        enteredPricePaise: price,
        mrpPerPackPaise: mrp,
      });
    }
    setBusy(true);
    setMessage(null);
    const result = await receiveAgainstOrder(order.id, {
      supplierInvoiceNo: invoice.trim(),
      receivedDate: date.trim(),
      idempotencyKey: keyRef.current,
      lines,
    });
    setBusy(false);
    if (!result.ok) {
      // the API counts only the rows that were sent; map its number back to the rows of the form
      const sentRows = rows
        .map((x, i) => [x, i] as const)
        .filter(([x]) => x.batch.trim() !== '')
        .map(([, i]) => i);
      return setMessage(poErrorMessage(result, sentRows));
    }
    onSaved(result.data.order);
  }

  return (
    <Modal
      wide
      title={r.title.replace('{number}', order.number)}
      onClose={onClose}
      form
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {r.cancel}
          </Button>
          <Button type="button" onClick={() => void onSave()} disabled={busy}>
            {busy ? r.saving : r.save}
          </Button>
        </>
      }
    >
      <div className="section-stack">
        <p className="type-small text-muted-foreground">{r.intro}</p>
        <FormGrid>
          <InputField
            label={r.invoice}
            value={invoice}
            maxLength={60}
            onChange={(e) => {
              touch();
              setInvoice(e.target.value);
            }}
          />
          <InputField
            label={r.date}
            value={date}
            maxLength={10}
            placeholder={copy.datePlaceholder}
            onChange={(e) => {
              touch();
              setDate(e.target.value);
            }}
          />
        </FormGrid>
        <ItemGrid
          label={r.itemsLabel}
          columns={[
            { id: 'medicine', label: r.medicine, width: 'minmax(12rem, 3fr)' },
            { id: 'batch', label: r.batch, width: 'minmax(7rem, 1.2fr)' },
            { id: 'expiry', label: r.expiry, width: '7rem' },
            { id: 'unit', label: r.unit, width: 'minmax(7rem, 1fr)' },
            { id: 'quantity', label: r.quantity, width: '6rem', align: 'end' },
            { id: 'free', label: r.free, width: '5.5rem', align: 'end' },
            { id: 'price', label: r.priceShort, width: '7.5rem', align: 'end' },
            { id: 'mrp', label: r.mrp, width: '7.5rem', align: 'end' },
          ]}
        >
          {rows.map((x, index) => {
            const firstOfLine = rows.findIndex((y) => y.line.id === x.line.id) === index;
            return (
              <ItemRow key={x.key} testId="po-receive-row">
                <ItemCell label={r.medicine}>
                  {firstOfLine ? (
                    <p className="type-label-strong">
                      {x.line.medicineName}{' '}
                      <span className="type-small text-muted-foreground">
                        {r.stillToCome.replace('{text}', breakdownText(x.line.remaining, x.line))}
                      </span>
                    </p>
                  ) : null}
                  {lastRowOf(rows, x.line.id) === index ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        touch();
                        setRows((list) => {
                          const at = lastRowOf(list, x.line.id);
                          return [...list.slice(0, at + 1), blank(x.line), ...list.slice(at + 1)];
                        });
                      }}
                    >
                      {r.addBatch}
                    </Button>
                  ) : null}
                </ItemCell>
                <ItemCell label={r.batch}>
                  <InputField
                    label={r.batch}
                    hideLabel
                    value={x.batch}
                    maxLength={40}
                    onChange={(e) => set(x.key, { batch: e.target.value })}
                  />
                </ItemCell>
                <ItemCell label={r.expiry}>
                  <InputField
                    label={r.expiry}
                    hideLabel
                    value={x.expiry}
                    maxLength={10}
                    onChange={(e) => set(x.key, { expiry: e.target.value })}
                  />
                </ItemCell>
                <ItemCell label={r.unit}>
                  <SelectField
                    label={r.unit}
                    hideLabel
                    value={x.unit}
                    onChange={(e) => set(x.key, { unit: e.target.value as PoEntryUnit })}
                  >
                    {entryUnitsFor(x.line).map((level) => (
                      <option key={level} value={level}>
                        {entryUnitWord(level, x.line)}
                      </option>
                    ))}
                  </SelectField>
                </ItemCell>
                <ItemCell label={r.quantity} align="end">
                  <InputField
                    label={r.quantity}
                    hideLabel
                    inputMode="numeric"
                    value={x.quantity}
                    maxLength={7}
                    onChange={(e) => set(x.key, { quantity: e.target.value })}
                  />
                </ItemCell>
                <ItemCell label={r.free} align="end">
                  <InputField
                    label={r.free}
                    hideLabel
                    inputMode="numeric"
                    value={x.free}
                    maxLength={7}
                    onChange={(e) => set(x.key, { free: e.target.value })}
                  />
                </ItemCell>
                <ItemCell label={r.priceShort} align="end">
                  <InputField
                    label={r.price}
                    hideLabel
                    inputMode="decimal"
                    value={x.price}
                    maxLength={12}
                    onChange={(e) => set(x.key, { price: e.target.value })}
                  />
                </ItemCell>
                <ItemCell label={r.mrp} align="end">
                  <InputField
                    label={r.mrp}
                    hideLabel
                    inputMode="decimal"
                    value={x.mrp}
                    maxLength={12}
                    onChange={(e) => set(x.key, { mrp: e.target.value })}
                  />
                </ItemCell>
              </ItemRow>
            );
          })}
        </ItemGrid>
        {message ? <Alert tone="danger">{message}</Alert> : null}
      </div>
    </Modal>
  );
}

function PriceHistoryModal({ medicineId, onClose }: { medicineId: string; onClose: () => void }) {
  const h = copy.history;
  const [data, setData] = useState<PriceHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void getPriceHistory(medicineId).then((r) => {
      if (r.ok) setData(r.data);
      else setError(h.loadError);
    });
  }, [medicineId, h.loadError]);
  const columns: DataTableColumn<PriceHistory['items'][number]>[] = [
    { id: 'date', header: h.columns.date, cell: (r) => dateText(r.receivedDate), nowrap: true },
    { id: 'supplier', header: h.columns.supplier, cell: (r) => r.supplier.name ?? copy.none },
    {
      id: 'invoice',
      header: h.columns.invoice,
      cell: (r) => r.supplierInvoiceNo,
      hideOnPhone: true,
    },
    { id: 'batch', header: h.columns.batch, cell: (r) => r.batchNumber, hideOnPhone: true },
    {
      id: 'cost',
      align: 'end',
      header: h.columns.cost,
      cell: (r) => formatPaise(r.costPerPackPaise),
      nowrap: true,
    },
    {
      id: 'mrp',
      align: 'end',
      header: h.columns.mrp,
      cell: (r) => formatPaise(r.mrpPerPackPaise),
      nowrap: true,
      hideOnPhone: true,
    },
  ];
  return (
    <Modal wide title={h.title.replace('{name}', data?.medicine.name ?? '')} onClose={onClose} form>
      {error ? (
        <ErrorState message={error} onRetry={onClose} />
      ) : !data ? (
        <p className="type-label text-muted-foreground">{copy.loading}</p>
      ) : (
        <div className="section-stack">
          <p className="type-small text-muted-foreground">{h.intro}</p>
          {data.items.length === 0 ? (
            <p className="type-label text-muted-foreground">{h.empty}</p>
          ) : (
            <DataTable
              columns={columns}
              rows={data.items}
              stacksBelow="medium"
              ariaLabel={h.title.replace('{name}', data.medicine.name)}
              stackOnPhone
            />
          )}
          <div className="ph-dialog-foot">
            <Button type="button" variant="outline" onClick={onClose}>
              {h.close}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
