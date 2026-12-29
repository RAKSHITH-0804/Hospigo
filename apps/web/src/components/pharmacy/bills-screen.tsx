'use client';

import { Printer, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { TwoLine } from '@/components/ui/two-line';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDate, formatDateAndTime } from '@/lib/format-datetime';
import { billingGet } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { gstText, unitText } from '@/lib/pharmacy/billing-format';
import { billPrintHref } from '@/lib/pharmacy/billing-links';
import type { Paged } from '@/lib/pharmacy/billing-types';
import type { SaleRow, SaleView } from '@/lib/pharmacy/bills-types';
import { oneIfOne } from '@/lib/pharmacy/plural';
import { useDeepLink } from '@/lib/search/use-deep-link';

const copy = staffCopy.pharmacy.billing.bills;
const paging = staffCopy.pagination;
const status = staffCopy.pharmacy.billing.paymentStatus;
const kinds = staffCopy.pharmacy.billing.saleKind;

const STATUS_VARIANT: Record<string, BadgeVariant> = {
  PAID: 'success',
  PART_PAID: 'warning',
  UNPAID: 'neutral',
};

/**
 * The Bills tab. A person with the right to read sales sees every bill of the branch; a pharmacist sees "My bills"
 * (the API's sales/mine). Filters: day range, bill number, payment, kind. The API decides who sees which bill.
 */
export function BillsScreen({
  initial,
  mineOnly,
  canReturn,
}: {
  initial: Paged<SaleRow> | null;
  mineOnly: boolean;
  canReturn: boolean;
}) {
  const path = mineOnly ? 'sales/mine' : 'sales';
  const [data, setData] = useState<Paged<SaleRow> | null>(initial);
  const [error, setError] = useState<string | null>(initial ? null : copy.loadError);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [pay, setPay] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const first = useRef(true);
  // a bill chosen in the top bar search opens here (the id goes into the address of the read, so it is checked)
  useDeepLink('bill', (id) => {
    if (/^[A-Za-z0-9_-]{1,64}$/.test(id)) setOpenId(id);
  });

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const res = await billingGet<Paged<SaleRow>>(
        path,
        {
          from: from || undefined,
          to: to || undefined,
          q: q.trim() || undefined,
          status: pay || undefined,
          kind: !mineOnly && kind ? kind : undefined,
          page,
        },
        signal,
      );
      if (signal?.aborted) return;
      if (!res.ok) {
        setError(billingErrorMessage(res));
        return;
      }
      setError(null);
      setData(res.data);
    },
    [path, from, to, q, pay, kind, page, mineOnly],
  );

  useEffect(() => {
    // the first page came with the page itself
    if (first.current) {
      first.current = false;
      if (initial) return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => void load(controller.signal), q ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line
  }, [load]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = from !== '' || to !== '' || q !== '' || pay !== '' || kind !== '';
  const reset = (set: () => void) => {
    set();
    setPage(1);
  };

  const columns: DataTableColumn<SaleRow>[] = [
    {
      id: 'number',
      header: copy.columns.number,
      cell: (r) => (
        <button
          type="button"
          className="ui-name-link"
          onClick={() => setOpenId(r.id)}
          data-testid="pb-bill-open"
        >
          {r.saleNumber}
        </button>
      ),
    },
    { id: 'date', header: copy.columns.date, cell: (r) => formatDateAndTime(r.createdAt) },
    {
      id: 'customer',
      header: copy.columns.customer,
      hideOnPhone: true,
      cell: (r) => (
        <span>
          {r.customerName ?? copy.walkIn}
          {r.saleKind === 'DEPARTMENT_SUPPLY' ? (
            <span className="type-small block text-muted-foreground">{kinds[r.saleKind]}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: 'lines',
      header: copy.columns.lines,
      hideOnPhone: true,
      cell: (r) => String(r.lineCount),
    },
    {
      id: 'total',
      align: 'end',
      header: copy.columns.total,
      cell: (r) => formatPaise(r.totalPaise),
    },
    {
      id: 'paid',
      align: 'end',
      header: copy.columns.paid,
      hideOnPhone: true,
      cell: (r) => formatPaise(r.paidPaise),
    },
    {
      id: 'status',
      header: copy.columns.status,
      cell: (r) => (
        <Badge variant={STATUS_VARIANT[r.paymentStatus] ?? 'neutral'}>
          {status[r.paymentStatus] ?? r.paymentStatus}
        </Badge>
      ),
    },
    {
      id: 'action',
      header: copy.columns.action,
      cell: (r) => (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-haspopup="dialog"
          aria-label={`${copy.open} ${r.saleNumber}`}
          onClick={() => setOpenId(r.id)}
        >
          {copy.open}
        </Button>
      ),
    },
  ];

  return (
    <section className="ph-panel-body" aria-labelledby="pb-bills-title" data-testid="pb-bills">
      <div className="ui-panel-head" title={mineOnly ? copy.mineHint : copy.hint}>
        <CardHeading id="pb-bills-title" className="ui-panel-title">
          {mineOnly ? copy.mineTitle : copy.title}
        </CardHeading>
        <p className="sr-only">{mineOnly ? copy.mineHint : copy.hint}</p>
      </div>
      <FilterTabs
        label={copy.filters.status}
        value={pay}
        onChange={(v) => reset(() => setPay(v))}
        items={[
          { value: '', label: copy.filters.statusAll },
          { value: 'PAID', label: status.PAID! },
          { value: 'PART_PAID', label: status.PART_PAID! },
          { value: 'UNPAID', label: status.UNPAID! },
        ]}
      />
      <div className="ph-toolbar">
        <InputField
          label={copy.filters.from}
          type="date"
          value={from}
          onChange={(e) => reset(() => setFrom(e.target.value))}
        />
        <InputField
          label={copy.filters.to}
          type="date"
          value={to}
          onChange={(e) => reset(() => setTo(e.target.value))}
        />
        <InputField
          label={copy.filters.number}
          placeholder={copy.filters.numberPlaceholder}
          value={q}
          onChange={(e) => reset(() => setQ(e.target.value))}
          data-testid="pb-bills-search"
        />
        {mineOnly ? null : (
          <SelectField
            label={copy.filters.kind}
            value={kind}
            onChange={(e) => reset(() => setKind(e.target.value))}
          >
            <option value="">{copy.filters.kindAll}</option>
            <option value="SALE">{kinds.SALE}</option>
            <option value="DEPARTMENT_SUPPLY">{kinds.DEPARTMENT_SUPPLY}</option>
          </SelectField>
        )}
        {filtered ? (
          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFrom('');
                setTo('');
                setQ('');
                setPay('');
                setKind('');
                setPage(1);
              }}
            >
              {copy.filters.clear}
            </Button>
          </div>
        ) : null}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {data && data.items.length === 0 ? (
        <p className="type-small text-muted-foreground">{copy.empty}</p>
      ) : data ? (
        <DataTable columns={columns} rows={data.items} ariaLabel={copy.title} stackOnPhone />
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
        <BillModal key={openId} id={openId} canReturn={canReturn} onClose={() => setOpenId(null)} />
      ) : null}
    </section>
  );
}

function BillModal({
  id,
  canReturn,
  onClose,
}: {
  id: string;
  canReturn: boolean;
  onClose: () => void;
}) {
  const d = copy.detail;
  const [bill, setBill] = useState<SaleView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void billingGet<SaleView>(`sales/${id}`, undefined, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) setError(billingErrorMessage(res));
      else setBill(res.data);
    });
    return () => controller.abort();
  }, [id]);

  return (
    <Modal
      wide
      title={bill ? d.title.replace('{number}', bill.saleNumber) : copy.title}
      onClose={onClose}
      form
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {d.close}
          </Button>
          {bill && canReturn ? (
            <Link
              href={`/app/pharmacy/returns/new?sale=${encodeURIComponent(bill.id)}`}
              className={buttonVariants({ variant: 'outline' })}
              data-testid="pb-return-bill"
            >
              <RotateCcw aria-hidden="true" />
              {d.returnBill}
            </Link>
          ) : null}
          {bill
            ? (['TEXT', 'BILL'] as const).map((layout) => (
                <Link
                  key={layout}
                  href={`${billPrintHref(bill.id)}?layout=${layout}`}
                  target="_blank"
                  className={buttonVariants({
                    variant: layout === 'BILL' ? 'default' : 'outline',
                  })}
                  data-testid={`pb-print-${layout}`}
                >
                  <Printer aria-hidden="true" />
                  {d.print} {layout === 'BILL' ? d.printBill : d.printText}
                </Link>
              ))
            : null}
        </>
      }
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!bill ? null : (
        <div className="section-stack" data-testid="pb-bill-detail">
          <p className="type-small text-muted-foreground">
            {d.madeBy
              .replace('{name}', bill.billedByName ?? '')
              .replace('{date}', formatDateAndTime(bill.createdAt))}
          </p>
          <dl className="pb-facts">
            <div>
              <dt>{d.customer}</dt>
              <dd>{bill.customerName ?? copy.walkIn}</dd>
            </div>
            {bill.doctorName ? (
              <div>
                <dt>{d.doctor}</dt>
                <dd>{bill.doctorName}</dd>
              </div>
            ) : null}
            {bill.departmentName ? (
              <div>
                <dt>{d.department}</dt>
                <dd>{bill.departmentName}</dd>
              </div>
            ) : null}
          </dl>
          <h3 className="type-label">{d.lines}</h3>
          <DataTable
            ariaLabel={d.lines}
            stackOnPhone
            stacksBelow="tight"
            rows={bill.lines.map((l) => ({ ...l, id: String(l.lineNo) }))}
            columns={[
              {
                id: 'medicine',
                header: d.medicine,
                cell: (l) => (
                  <TwoLine
                    primary={l.medicineName}
                    secondary={
                      <>
                        <span className="block">
                          {d.batch} {l.batchNumber} · {d.expiry} {formatDate(l.expiryDate)}
                        </span>
                        {l.returnedUnits > 0 ? (
                          <span className="block">
                            {oneIfOne(
                              d.returned.replace('{n}', String(l.returnedUnits)),
                              l.returnedUnits,
                            )}
                          </span>
                        ) : null}
                        {l.priceChanged && l.priceChangeReason ? (
                          <span className="block">
                            {d.priceChanged.replace('{reason}', l.priceChangeReason)}
                          </span>
                        ) : null}
                        {l.discountPaise > 0 ? (
                          <span className="block">
                            {d.discount
                              .replace('{amount}', formatPaise(l.discountPaise))
                              .replace('{reason}', l.discountReason ?? '')}
                          </span>
                        ) : null}
                      </>
                    }
                  />
                ),
              },
              { id: 'quantity', header: d.quantity, cell: (l) => unitText(l.unit, l.quantity) },
              {
                id: 'rate',
                align: 'end',
                header: d.rate,
                cell: (l) => formatPaise(l.unitRatePaise),
              },
              {
                id: 'gst',
                align: 'end',
                header: d.gst,
                cell: (l) => (l.gstRateBp === null ? '' : gstText(l.gstRateBp)),
              },
              {
                id: 'amount',
                align: 'end',
                header: d.amount,
                cell: (l) => <strong>{formatPaise(l.lineTotalPaise)}</strong>,
              },
            ]}
          />
          <h3 className="type-label">{d.payments}</h3>
          {bill.payments.length === 0 ? (
            <p className="type-small text-muted-foreground">{d.noPayments}</p>
          ) : (
            <ul className="pb-facts-list">
              {bill.payments.map((p) => (
                <li key={p.id}>
                  {p.modeName} {formatPaise(p.amountPaise)}
                  {p.referenceNo ? ` · ${d.reference.replace('{ref}', p.referenceNo)}` : ''}
                  <span className="type-small text-muted-foreground">
                    {' '}
                    · {formatDateAndTime(p.paidAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <dl className="pb-sum" aria-label={d.totals}>
            {bill.discountPaise > 0 ? (
              <div>
                <dt>{d.discountTotal}</dt>
                <dd>{formatPaise(bill.discountPaise)}</dd>
              </div>
            ) : null}
            <div>
              <dt>{d.taxable}</dt>
              <dd>{formatPaise(bill.taxablePaise)}</dd>
            </div>
            <div>
              <dt>{d.gstTotal}</dt>
              <dd>{formatPaise(bill.gstPaise)}</dd>
            </div>
            {bill.roundOffPaise !== 0 ? (
              <div>
                <dt>{d.roundOff}</dt>
                <dd>{formatPaise(bill.roundOffPaise)}</dd>
              </div>
            ) : null}
            <div className="pb-grand">
              <dt>{d.total}</dt>
              <dd data-testid="pb-bill-total">{formatPaise(bill.totalPaise)}</dd>
            </div>
            <div>
              <dt>{d.paid}</dt>
              <dd>{formatPaise(bill.paidPaise)}</dd>
            </div>
            {bill.refundedPaise > 0 ? (
              <div>
                <dt>{d.refunded}</dt>
                <dd>{formatPaise(bill.refundedPaise)}</dd>
              </div>
            ) : null}
            {bill.duePaise > 0 ? (
              <div>
                <dt>{d.due}</dt>
                <dd>{formatPaise(bill.duePaise)}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      )}
    </Modal>
  );
}
