'use client';

import { Download } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { TableSkeleton } from '@/components/states/skeletons';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDate, formatDateAndTime } from '@/lib/format-datetime';
import { billingGet, billingSend, billingUrl, newAttemptKey } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { inputOfPaise, paiseOfInput } from '@/lib/pharmacy/billing-format';
import type { Paged } from '@/lib/pharmacy/billing-types';
import type { PaymentMode } from '@/lib/pharmacy/counter-types';
import type { DueRow, DuesOf, ReceiptView } from '@/lib/pharmacy/credit-types';

const copy = staffCopy.pharmacy.billing.credit.dues;
const types = staffCopy.pharmacy.billing.credit.customers.types;
const paging = staffCopy.pagination;

/** The Dues tab: who owes the pharmacy, how old it is, a payment taken oldest bill first, receipts, an Excel file. */
export function DuesScreen({
  initial,
  canSettle,
  canExport,
  title = copy.title,
}: {
  /** The panel heading where the list is shown outside the Pharmacy. */
  title?: string;
  initial: Paged<DueRow> | null;
  canSettle: boolean;
  canExport: boolean;
}) {
  const [data, setData] = useState<Paged<DueRow> | null>(initial);
  const [error, setError] = useState<string | null>(initial ? null : copy.loadError);
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const first = useRef(true);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const res = await billingGet<Paged<DueRow>>('dues', { page }, signal);
      if (signal?.aborted) return;
      if (!res.ok) {
        setError(billingErrorMessage(res));
        return;
      }
      setError(null);
      setData(res.data);
    },
    [page],
  );
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (initial) return;
    }
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, initial]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const columns: DataTableColumn<DueRow & { id: string }>[] = [
    {
      id: 'name',
      header: copy.columns.name,
      cell: (r) => (
        <button
          type="button"
          className="ui-name-link"
          onClick={() => setOpenId(r.customerId)}
          data-testid="pb-due-open"
        >
          {r.name}
        </button>
      ),
    },
    {
      id: 'type',
      header: copy.columns.type,
      hideOnPhone: true,
      cell: (r) => types[r.customerType] ?? r.customerType,
    },
    {
      id: 'due',
      align: 'end',
      header: copy.columns.due,
      cell: (r) => <strong>{formatPaise(r.duePaise)}</strong>,
    },
    { id: 'bills', header: copy.columns.bills, hideOnPhone: true, cell: (r) => String(r.bills) },
    {
      id: 'oldest',
      header: copy.columns.oldest,
      hideOnPhone: true,
      cell: (r) => formatDate(r.oldest),
    },
    {
      id: 'd30',
      align: 'end',
      header: copy.columns.d30,
      hideOnPhone: true,
      cell: (r) => formatPaise(r.within30Paise),
    },
    {
      id: 'd60',
      align: 'end',
      header: copy.columns.d60,
      hideOnPhone: true,
      cell: (r) => formatPaise(r.from31To60Paise),
    },
    {
      id: 'd60p',
      align: 'end',
      header: copy.columns.d60plus,
      hideOnPhone: true,
      cell: (r) => formatPaise(r.over60Paise),
    },
  ];

  return (
    <section className="ph-panel-body" aria-labelledby="pb-dues-title" data-testid="pb-dues">
      <div className="ui-panel-head" title={copy.hint}>
        <CardHeading id="pb-dues-title" className="ui-panel-title">
          {title}
        </CardHeading>
        <p className="sr-only">{copy.hint}</p>
        {canExport ? (
          <a
            href={billingUrl('dues/export')}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            download
            data-testid="pb-dues-export"
          >
            <Download aria-hidden="true" />
            {copy.export}
          </a>
        ) : null}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {data && data.items.length === 0 ? (
        <p className="type-small text-muted-foreground">{copy.empty}</p>
      ) : data ? (
        <DataTable
          columns={columns}
          rows={data.items.map((r) => ({ ...r, id: r.customerId }))}
          ariaLabel={copy.title}
          stackOnPhone
        />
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
      {openId ? (
        <DueModal
          customerId={openId}
          canSettle={canSettle}
          onClose={() => setOpenId(null)}
          onChanged={() => void load()}
        />
      ) : null}
    </section>
  );
}

function DueModal({
  customerId,
  canSettle,
  onClose,
  onChanged,
}: {
  customerId: string;
  canSettle: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<DuesOf | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [taking, setTaking] = useState(false);
  const [done, setDone] = useState<ReceiptView | null>(null);

  const reload = useCallback(
    async (signal?: AbortSignal) => {
      const res = await billingGet<DuesOf>(`dues/${customerId}`, undefined, signal);
      if (signal?.aborted) return;
      if (!res.ok) setError(billingErrorMessage(res));
      else setData(res.data);
    },
    [customerId],
  );
  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, [reload]);

  if (taking && data) {
    return (
      <SettleDialog
        data={data}
        onCancel={() => setTaking(false)}
        onDone={(receipt) => {
          setTaking(false);
          setDone(receipt);
          void reload();
          onChanged();
        }}
      />
    );
  }
  const owed = data ? data.bills.reduce((n, b) => n + b.duePaise, 0) : 0;
  return (
    <Modal
      wide
      title={data ? copy.detailTitle.replace('{name}', data.customer.name) : copy.title}
      onClose={onClose}
      form
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {copy.close}
          </Button>
          {canSettle && owed > 0 ? (
            <Button type="button" onClick={() => setTaking(true)} data-testid="pb-take-payment">
              {copy.take}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="section-stack" data-testid="pb-due-detail">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!data && !error ? <TableSkeleton rows={3} /> : null}
        {done ? (
          <Alert tone="info">
            {copy.settle.done.replace('{number}', done.receiptNumber)}{' '}
            <Link
              href={`/app/pharmacy/dues/receipts/${done.id}/print`}
              target="_blank"
              data-testid="pb-receipt-link"
            >
              {copy.printReceipt}
            </Link>
          </Alert>
        ) : null}
        {data ? (
          <>
            <p className="pb-owed">
              <span>{copy.totalOwed}</span>
              <strong data-testid="pb-due-total">{formatPaise(owed)}</strong>
            </p>
            <h3 className="type-label">{copy.openBills}</h3>
            {data.bills.length === 0 ? (
              <p className="type-small text-muted-foreground">{copy.empty}</p>
            ) : (
              <ul className="pb-boxed-list">
                {data.bills.map((b) => (
                  <li key={b.id}>
                    {copy.billLine
                      .replace('{number}', b.saleNumber)
                      .replace('{date}', formatDate(b.createdAt))
                      .replace('{total}', formatPaise(b.totalPaise))
                      .replace('{due}', formatPaise(b.duePaise))}
                  </li>
                ))}
              </ul>
            )}
            <h3 className="type-label">{copy.receipts}</h3>
            {data.receipts.length === 0 ? (
              <p className="type-small text-muted-foreground">{copy.noReceipts}</p>
            ) : (
              <ul className="pb-boxed-list">
                {data.receipts.map((r) => (
                  <li key={r.id}>
                    {copy.receiptLine
                      .replace('{number}', r.receiptNumber)
                      .replace('{date}', formatDateAndTime(r.createdAt))
                      .replace('{total}', formatPaise(r.totalPaise))}{' '}
                    <Link href={`/app/pharmacy/dues/receipts/${r.id}/print`} target="_blank">
                      {copy.printReceipt}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}
      </div>
    </Modal>
  );
}

type Entry = { amountText: string; referenceNo: string };

function SettleDialog({
  data,
  onCancel,
  onDone,
}: {
  data: DuesOf;
  onCancel: () => void;
  onDone: (receipt: ReceiptView) => void;
}) {
  const s = copy.settle;
  const owed = data.bills.reduce((n, b) => n + b.duePaise, 0);
  const [modes, setModes] = useState<PaymentMode[] | null>(null);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef<{ sig: string; key: string } | null>(null);
  const submitting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void billingGet<{ items: PaymentMode[] }>(
      'counter/payment-modes',
      undefined,
      controller.signal,
    ).then((res) => {
      if (!controller.signal.aborted) setModes(res.ok ? res.data.items : []);
    });
    return () => controller.abort();
  }, []);

  const sorted = useMemo(
    () => [...(modes ?? [])].sort((a, b) => Number(b.code === 'CASH') - Number(a.code === 'CASH')),
    [modes],
  );
  const entryOf = (id: string): Entry => entries[id] ?? { amountText: '', referenceNo: '' };
  const set = (id: string, p: Partial<Entry>) =>
    setEntries((e) => ({ ...e, [id]: { ...entryOf(id), ...p } }));

  let bad = false;
  let taking = 0;
  for (const m of sorted) {
    const t = entryOf(m.id).amountText.trim();
    if (t === '') continue;
    const p = paiseOfInput(t);
    if (p === null) bad = true;
    else taking += p;
  }
  const over = taking > owed;

  /** The rule the API applies (oldest bill first), shown before the payment is taken. */
  const preview = useMemo(() => {
    let left = taking;
    return data.bills
      .map((b) => {
        const take = Math.min(left, b.duePaise);
        left -= take;
        return { b, take };
      })
      .filter((x) => x.take > 0);
  }, [data.bills, taking]);

  async function confirm() {
    if (submitting.current) return;
    if (taking <= 0 || bad || over) {
      setError(bad ? s.badAmount : over ? s.more : s.nothing);
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError(null);
    const payments = sorted
      .map((m) => ({ m, p: paiseOfInput(entryOf(m.id).amountText.trim()) ?? 0 }))
      .filter(({ p }) => p > 0)
      .map(({ m, p }) => ({
        paymentModeId: m.id,
        amountPaise: p,
        referenceNo:
          entryOf(m.id).referenceNo.trim() === '' ? null : entryOf(m.id).referenceNo.trim(),
      }));
    const body = { customerId: data.customer.id, payments };
    const sig = JSON.stringify(body);
    if (!attempt.current || attempt.current.sig !== sig) {
      attempt.current = { sig, key: newAttemptKey('due') };
    }
    const res = await billingSend<ReceiptView>('POST', 'dues/settle', {
      ...body,
      idempotencyKey: attempt.current.key,
    });
    submitting.current = false;
    setBusy(false);
    if (!res.ok) {
      setError(billingErrorMessage(res));
      return;
    }
    onDone(res.data);
  }

  return (
    <Modal
      title={s.title.replace('{name}', data.customer.name)}
      onClose={() => {
        // a payment on its way keeps its key: the dialog cannot be closed and opened again meanwhile
        if (!submitting.current) onCancel();
      }}
      form
      footer={
        <>
          <Button type="button" variant="outline" onClick={onCancel}>
            {s.cancel}
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => void confirm()}
            data-testid="pb-settle-confirm"
          >
            {busy ? s.busy : s.confirm}
          </Button>
        </>
      }
    >
      <div className="section-stack billing-settle" data-testid="pb-settle">
        <p>{s.owes.replace('{amount}', formatPaise(owed))}</p>
        {modes && modes.length === 0 ? (
          <p className="type-small text-muted-foreground">{s.noModes}</p>
        ) : null}
        <div className="pb-pay-rows">
          {sorted.map((m) => {
            const e = entryOf(m.id);
            const has = e.amountText.trim() !== '' && paiseOfInput(e.amountText) !== null;
            return (
              <div key={m.id} className="pb-pay-row">
                <div className="pb-pay-amount">
                  <span className="pb-pay-label">{m.name}</span>
                  <InputField
                    label={s.mode.replace('{mode}', m.name)}
                    hideLabel
                    aria-label={s.mode.replace('{mode}', m.name)}
                    inputMode="decimal"
                    value={e.amountText}
                    data-testid={`pb-settle-${m.code}`}
                    onChange={(ev) => set(m.id, { amountText: ev.target.value })}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const others = sorted
                        .filter((x) => x.id !== m.id)
                        .reduce((n, x) => n + (paiseOfInput(entryOf(x.id).amountText) ?? 0), 0);
                      set(m.id, { amountText: inputOfPaise(Math.max(owed - others, 0)) });
                    }}
                  >
                    {s.fill}
                  </Button>
                </div>
                {m.requiresReference && has ? (
                  <InputField
                    label={s.reference.replace('{mode}', m.name)}
                    hideLabel
                    aria-label={s.reference.replace('{mode}', m.name)}
                    placeholder={s.reference.replace('{mode}', m.name)}
                    value={e.referenceNo}
                    maxLength={60}
                    data-testid={`pb-settle-ref-${m.code}`}
                    onChange={(ev) => set(m.id, { referenceNo: ev.target.value })}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
        <p>
          {s.amountTotal}:{' '}
          <strong data-testid="pb-settle-total">{bad ? '' : formatPaise(taking)}</strong>
        </p>
        {preview.length > 0 ? (
          <div data-testid="pb-settle-preview">
            <p className="type-label">{s.preview}</p>
            <ul className="pb-facts-list">
              {preview.map(({ b, take }) => (
                <li key={b.id}>
                  {s.previewLine
                    .replace('{number}', b.saleNumber)
                    .replace('{amount}', formatPaise(take))}{' '}
                  ({take === b.duePaise ? s.previewFull : s.previewPart})
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {over ? <Alert tone="danger">{s.more}</Alert> : null}
        {error ? (
          <div data-testid="pb-settle-error">
            <Alert tone="danger">{error}</Alert>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
