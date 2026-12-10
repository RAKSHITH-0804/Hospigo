'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { DayCollectionReport } from '@/components/pharmacy/day-collection-report';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { Pagination } from '@/components/ui/pagination';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { dayInZone, formatDate, formatDateAndTime, hospitalTimeZone } from '@/lib/format-datetime';
import { billingGet, billingUrl } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { gstText } from '@/lib/pharmacy/billing-format';

const copy = staffCopy.pharmacy.billing.reports;
const paging = staffCopy.pagination;
const WEEK_DAYS = 6;

type Row = Record<string, string | number | null | undefined>;
type Answer = {
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
  total?: number;
  items: Row[];
  totals?: Row;
  /** Stock value only: medicines below 0, left out of the value and counted here. */
  negative?: { medicines: number; units: number };
};

type Def = {
  columns: Array<{
    id: string;
    header: string;
    cell: (r: Row) => ReactNode;
    total?: (t: Row) => ReactNode;
    phone?: boolean;
  }>;
  paged: boolean;
  needsDays: boolean;
};

/** A money cell: tagged so the table puts it at the right edge. */
const money = (f: (r: Row) => ReactNode) => Object.assign(f, { money: true });
const m = (k: string) => money((r: Row) => formatPaise(Number(r[k] ?? 0)));
const t = (k: string) => (r: Row) => String(r[k] ?? '');
const mt = (k: string) => money((r: Row) => formatPaise(Number(r[k] ?? 0)));

/** The Day collection draws its own screen; this stands in so the generic code has a definition. */
const NO_DEF: Def = { columns: [], paged: false, needsDays: false };

const DEFS: Record<string, Def> = {
  'daily-sales': {
    paged: true,
    needsDays: true,
    columns: [
      { id: 'day', header: copy.daily.day, cell: (r) => formatDate(String(r.day)) },
      { id: 'bills', header: copy.daily.bills, cell: t('bills'), total: t('bills') },
      {
        id: 'taxable',
        header: copy.daily.taxable,
        cell: m('taxablePaise'),
        total: mt('taxablePaise'),
        phone: false,
      },
      {
        id: 'gst',
        header: copy.daily.gst,
        cell: m('gstPaise'),
        total: mt('gstPaise'),
        phone: false,
      },
      {
        id: 'discount',
        header: copy.daily.discount,
        cell: m('discountPaise'),
        total: mt('discountPaise'),
        phone: false,
      },
      { id: 'total', header: copy.daily.total, cell: m('totalPaise'), total: mt('totalPaise') },
      {
        id: 'returned',
        header: copy.daily.returned,
        cell: m('returnedPaise'),
        total: mt('returnedPaise'),
        phone: false,
      },
      { id: 'net', header: copy.daily.net, cell: m('netPaise'), total: mt('netPaise') },
    ],
  },
  'payment-modes': {
    paged: false,
    needsDays: true,
    columns: [
      { id: 'name', header: copy.modes.name, cell: t('name') },
      { id: 'sales', header: copy.modes.sales, cell: m('salesPaise'), total: mt('salesPaise') },
      { id: 'dues', header: copy.modes.dues, cell: m('duesPaise'), total: mt('duesPaise') },
      {
        id: 'refunds',
        header: copy.modes.refunds,
        cell: m('refundsPaise'),
        total: mt('refundsPaise'),
      },
      { id: 'net', header: copy.modes.net, cell: m('netPaise'), total: mt('netPaise') },
    ],
  },
  'gst-summary': {
    paged: false,
    needsDays: true,
    columns: [
      { id: 'rate', header: copy.gst.rate, cell: (r) => gstText(Number(r.gstRateBp ?? 0)) },
      { id: 'st', header: copy.gst.soldTaxable, cell: m('soldTaxablePaise'), phone: false },
      { id: 'sg', header: copy.gst.soldGst, cell: m('soldGstPaise'), phone: false },
      { id: 'rt', header: copy.gst.returnedTaxable, cell: m('returnedTaxablePaise'), phone: false },
      { id: 'rg', header: copy.gst.returnedGst, cell: m('returnedGstPaise'), phone: false },
      { id: 'tx', header: copy.gst.taxable, cell: m('taxablePaise'), total: mt('taxablePaise') },
      { id: 'gs', header: copy.gst.gst, cell: m('gstPaise'), total: mt('gstPaise') },
      {
        id: 'cg',
        header: copy.gst.cgst,
        cell: m('cgstPaise'),
        total: mt('cgstPaise'),
        phone: false,
      },
      {
        id: 'sgst',
        header: copy.gst.sgst,
        cell: m('sgstPaise'),
        total: mt('sgstPaise'),
        phone: false,
      },
    ],
  },
  returns: {
    paged: true,
    needsDays: true,
    columns: [
      { id: 'n', header: copy.returns.number, cell: t('creditNoteNumber') },
      { id: 'b', header: copy.returns.bill, cell: t('saleNumber'), phone: false },
      { id: 'd', header: copy.returns.date, cell: (r) => formatDateAndTime(String(r.createdAt)) },
      { id: 'r', header: copy.returns.reason, cell: t('reason'), phone: false },
      { id: 't', header: copy.returns.total, cell: m('totalPaise'), total: mt('totalPaise') },
      {
        id: 'f',
        header: copy.returns.refund,
        cell: m('refundPaise'),
        total: mt('refundPaise'),
        phone: false,
      },
      { id: 'u', header: copy.returns.due, cell: m('dueReductionPaise'), phone: false },
    ],
  },
  discounts: {
    paged: true,
    needsDays: true,
    columns: [
      { id: 'b', header: copy.discounts.bill, cell: t('saleNumber') },
      {
        id: 'd',
        header: copy.discounts.date,
        cell: (r) => formatDateAndTime(String(r.createdAt)),
        phone: false,
      },
      {
        id: 'x',
        header: copy.discounts.discount,
        cell: m('discountPaise'),
        total: mt('discountPaise'),
      },
      { id: 'o', header: copy.discounts.offer, cell: (r) => String(r.offerName ?? '') },
      {
        id: 'r',
        header: copy.discounts.reasons,
        cell: (r) =>
          Array.isArray(r.reasons) ? (r.reasons as string[]).join(', ') : String(r.reasons ?? ''),
        phone: false,
      },
      { id: 'u', header: copy.discounts.by, cell: t('billedBy'), phone: false },
    ],
  },
  'price-changes': {
    paged: true,
    needsDays: true,
    columns: [
      { id: 'b', header: copy.prices.bill, cell: t('saleNumber') },
      {
        id: 'd',
        header: copy.prices.date,
        cell: (r) => formatDateAndTime(String(r.createdAt)),
        phone: false,
      },
      { id: 'm', header: copy.prices.medicine, cell: t('medicineName') },
      { id: 'q', header: copy.prices.quantity, cell: t('quantity'), phone: false },
      { id: 'o', header: copy.prices.original, cell: m('originalUnitPricePaise') },
      { id: 'n', header: copy.prices.now, cell: m('newUnitPricePaise') },
      { id: 'r', header: copy.prices.reason, cell: t('reason'), phone: false },
      { id: 'u', header: copy.prices.by, cell: t('changedBy'), phone: false },
    ],
  },
  'stock-value': {
    paged: true,
    needsDays: false,
    columns: [
      { id: 'n', header: copy.stock.medicine, cell: t('name') },
      { id: 'u', header: copy.stock.units, cell: t('units') },
      { id: 'c', header: copy.stock.cost, cell: m('costPaise'), total: mt('costPaise') },
      { id: 'm', header: copy.stock.mrp, cell: m('mrpPaise'), total: mt('mrpPaise') },
      {
        id: 'e',
        header: copy.stock.expired,
        cell: m('expiredCostPaise'),
        total: mt('expiredCostPaise'),
        phone: false,
      },
    ],
  },
  register: {
    paged: true,
    needsDays: true,
    columns: [
      { id: 'd', header: copy.register.date, cell: (r) => formatDateAndTime(String(r.createdAt)) },
      {
        id: 's',
        header: copy.register.schedule,
        cell: (r) => (r.schedule === 'NARCOTIC' ? 'X' : String(r.schedule)),
      },
      { id: 'm', header: copy.register.medicine, cell: t('medicine') },
      { id: 'b', header: copy.register.batch, cell: t('batch'), phone: false },
      { id: 'u', header: copy.register.units, cell: t('units') },
      { id: 'p', header: copy.register.patient, cell: t('patientName') },
      { id: 'a', header: copy.register.age, cell: (r) => String(r.patientAge ?? ''), phone: false },
      { id: 'ad', header: copy.register.address, cell: t('patientAddress'), phone: false },
      { id: 'pr', header: copy.register.prescriber, cell: t('prescriberName'), phone: false },
      { id: 'rg', header: copy.register.regNo, cell: t('prescriberRegNo'), phone: false },
      {
        id: 'rx',
        header: copy.register.rxDate,
        cell: (r) => formatDate(String(r.rxDate ?? '')),
        phone: false,
      },
      { id: 'bl', header: copy.register.bill, cell: t('saleNumber'), phone: false },
    ],
  },
};

const rowKey = (r: Row, i: number) =>
  String(r.id ?? r.saleId ?? r.day ?? r.paymentModeId ?? r.gstRateBp ?? r.medicineId ?? i) +
  ':' +
  i;

/**
 * The Reports tab (admin): a day range in the hospital's days and one report at a time. Every number is the API's;
 * totals come in their own row. The register has its own right and is not listed without it.
 */
export function ReportsScreen({
  canRegister,
  branchName = '',
}: {
  canRegister: boolean;
  branchName?: string;
}) {
  // the Day collection is the first report (it replaces the cash-drawer check)
  const names = [
    'day-collection',
    ...Object.keys(DEFS).filter((k) => k !== 'register' || canRegister),
  ];
  const today = dayInZone(new Date(), hospitalTimeZone());
  const weekAgo = dayInZone(new Date(Date.now() - WEEK_DAYS * 86_400_000), hospitalTimeZone());
  const [report, setReport] = useState(names[0]!);
  const [from, setFrom] = useState(weekAgo);
  const [to, setTo] = useState(today);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const def = DEFS[report] ?? NO_DEF;

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (report === 'day-collection') return; // it loads its own numbers
      const res = await billingGet<Answer>(
        `reports/${report}`,
        {
          from: def.needsDays ? from : undefined,
          to: def.needsDays ? to : undefined,
          page: def.paged ? page : undefined,
        },
        signal,
      );
      if (signal?.aborted) return;
      if (!res.ok) {
        setError(billingErrorMessage(res));
        setData(null);
        return;
      }
      setError(null);
      setData(res.data);
    },
    [report, from, to, page, def.needsDays, def.paged],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const columns: DataTableColumn<Row & { id: string }>[] = def.columns.map((c) => ({
    id: c.id,
    header: c.header,
    hideOnPhone: c.phone === false,
    align: (c.cell as { money?: boolean }).money ? 'end' : undefined,
    cell: (r) => c.cell(r),
  }));
  const totalsRow = useMemo(() => {
    if (!data?.totals || !def.columns.some((c) => c.total)) return null;
    const cells = def.columns.map((c) => (c.total ? c.total(data.totals!) : ''));
    return cells;
  }, [data, def.columns]);
  const totalPages =
    data?.total !== undefined && data.pageSize
      ? Math.max(1, Math.ceil(data.total / data.pageSize))
      : 1;
  const daily = report === 'daily-sales' && data ? data.items : [];
  const maxNet = Math.max(1, ...daily.map((d) => Math.max(0, Number(d.netPaise ?? 0))));

  const picker = (
    <SelectField
      label={copy.reportLabel}
      value={report}
      onChange={(e) => {
        setReport(e.target.value);
        setPage(1);
      }}
      data-testid="pb-report-select"
    >
      {names.map((k) => (
        <option key={k} value={k}>
          {copy.names[k]}
        </option>
      ))}
    </SelectField>
  );
  if (report === 'day-collection') {
    return (
      <section className="section-stack" data-testid="pb-reports">
        <div className="pb-filters">{picker}</div>
        <DayCollectionReport branchName={branchName} />
      </section>
    );
  }

  return (
    <section className="section-stack" aria-labelledby="pb-reports-title" data-testid="pb-reports">
      <div>
        <h2 id="pb-reports-title" className="type-section-title">
          {copy.title}
        </h2>
        <p className="type-small text-muted-foreground">{copy.hint}</p>
      </div>
      <div className="pb-filters">
        <SelectField
          label={copy.reportLabel}
          value={report}
          onChange={(e) => {
            setReport(e.target.value);
            setPage(1);
          }}
          data-testid="pb-report-select"
        >
          {names.map((k) => (
            <option key={k} value={k}>
              {copy.names[k]}
            </option>
          ))}
        </SelectField>
        {def.needsDays ? (
          <>
            <InputField
              label={copy.from}
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
              data-testid="pb-report-from"
            />
            <InputField
              label={copy.to}
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
              data-testid="pb-report-to"
            />
          </>
        ) : null}
        {report === 'gst-summary' ? (
          <div className="flex items-end">
            <a
              href={`${billingUrl('reports/gst-summary/export', { from, to })}`}
              className={buttonVariants({ variant: 'outline' })}
              download
              data-testid="pb-gst-excel"
            >
              {copy.excel}
            </a>
          </div>
        ) : null}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {daily.length > 1 ? (
        <div data-testid="pb-chart">
          <p className="type-label">{copy.chart.title}</p>
          <div className="pb-bars" role="img" aria-label={copy.chart.title}>
            {[...daily].reverse().map((d) => (
              <div
                key={String(d.day)}
                className="pb-bar"
                style={{
                  height: `${Math.round((Math.max(0, Number(d.netPaise ?? 0)) / maxNet) * 100)}%`,
                }}
                title={copy.chart.bar
                  .replace('{day}', formatDate(String(d.day)))
                  .replace('{amount}', formatPaise(Number(d.netPaise ?? 0)))}
              />
            ))}
          </div>
        </div>
      ) : null}
      {report === 'stock-value' && data?.negative && data.negative.medicines > 0 ? (
        <Alert tone="warning">
          <span data-testid="pb-report-negative">
            {data.negative.medicines === 1
              ? copy.stock.negativeOne
              : copy.stock.negativeMany.replace('{n}', String(data.negative.medicines))}
          </span>
        </Alert>
      ) : null}
      {data && data.items.length === 0 ? (
        <p className="type-small text-muted-foreground" data-testid="pb-report-empty">
          {copy.empty}
        </p>
      ) : data ? (
        <DataTable
          columns={columns}
          rows={data.items.map((r, i) => ({ ...r, id: rowKey(r, i) }))}
          ariaLabel={copy.names[report]}
          stackOnPhone
        />
      ) : null}
      {totalsRow && data && data.items.length > 0 ? (
        <div
          className="pb-report-totals"
          data-testid="pb-report-totals"
          aria-label={copy.totalsRow}
        >
          <span className="type-label">{copy.totalsRow}</span>
          {def.columns.map((c, i) =>
            c.total ? (
              <span key={c.id} className="pb-chip" data-tone="blue">
                {c.header}: {String(totalsRow[i] ?? '')}
              </span>
            ) : null,
          )}
        </div>
      ) : null}
      {def.paged ? (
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
      ) : null}
    </section>
  );
}
