'use client';

import { Banknote, HandCoins, ReceiptIndianRupee, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { dayInZone, hospitalTimeZone } from '@/lib/format-datetime';
import { billingGet, billingUrl } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { Panel } from '@/components/ui/panel';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';

const copy = staffCopy.pharmacy.billing.reports.dayCollection;
const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((t, [k, v]) => t.replaceAll(`{${k}}`, String(v)), text);

type Money = {
  bills: number;
  cashPaise: number;
  upiPaise: number;
  otherPaise: number;
  creditPaise: number;
  soldPaise: number;
  returns: number;
  returnedPaise: number;
  netPaise: number;
};
type PersonRow = Money & { userId: string; name: string };
export type DayCollectionAnswer = {
  date: string;
  rows: PersonRow[];
  totals: Money;
  later: {
    duesCashPaise: number;
    duesUpiPaise: number;
    duesOtherPaise: number;
    refundCashPaise: number;
    refundUpiPaise: number;
    refundOtherPaise: number;
  };
};

type TableRow = Money & { id: string; name: string; total?: boolean };

/**
 * Reports > Day collection: money taken at the counter in one day, by person. Every figure is the API's (the same money
 * logic as the bills and the credit notes); nothing is added up here except the table's Total row, which is the API's totals.
 */
export function DayCollectionReport({
  branchName,
  picker,
}: {
  branchName: string;
  /** The report choice of the Reports tab, first in this report's toolbar. */
  picker?: ReactNode;
}) {
  const [date, setDate] = useState(() => dayInZone(new Date(), hospitalTimeZone()));
  const [userId, setUserId] = useState('');
  const [data, setData] = useState<DayCollectionAnswer | null>(null);
  const [people, setPeople] = useState<Array<{ userId: string; name: string }>>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const res = await billingGet<DayCollectionAnswer>(
        'reports/day-collection',
        { date, userId: userId || undefined },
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
      // the person list is kept from the unfiltered answer, so a filtered answer does not empty it
      if (!userId) setPeople(res.data.rows.map((r) => ({ userId: r.userId, name: r.name })));
    },
    [date, userId],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const showOther = (data?.totals.otherPaise ?? 0) > 0;
  const columns: DataTableColumn<TableRow>[] = [
    {
      id: 'name',
      header: copy.columns.person,
      cell: (r) => (r.total ? <strong>{r.name}</strong> : r.name),
    },
    { id: 'bills', align: 'end', header: copy.columns.bills, cell: (r) => String(r.bills) },
    {
      id: 'cash',
      align: 'end',
      header: copy.columns.cash,
      cell: (r) => formatPaise(r.cashPaise),
      nowrap: true,
    },
    {
      id: 'upi',
      align: 'end',
      header: copy.columns.upi,
      cell: (r) => formatPaise(r.upiPaise),
      nowrap: true,
    },
    ...(showOther
      ? [
          {
            id: 'other',
            align: 'end' as const,
            header: copy.columns.other,
            cell: (r: TableRow) => formatPaise(r.otherPaise),
            nowrap: true,
          },
        ]
      : []),
    {
      id: 'credit',
      header: copy.columns.credit,
      cell: (r) => formatPaise(r.creditPaise),
      nowrap: true,
    },
    {
      id: 'sold',
      align: 'end',
      header: copy.columns.sold,
      cell: (r) => formatPaise(r.soldPaise),
      nowrap: true,
    },
    {
      id: 'returned',
      header: copy.columns.returns,
      cell: (r) => formatPaise(r.returnedPaise),
      nowrap: true,
    },
    {
      id: 'net',
      align: 'end',
      header: copy.columns.net,
      cell: (r) => formatPaise(r.netPaise),
      nowrap: true,
    },
  ];

  const rows: TableRow[] = data
    ? [
        ...data.rows.map((r) => ({ ...r, id: r.userId })),
        { ...data.totals, id: 'total', name: copy.total, total: true },
      ]
    : [];
  const later = data?.later;
  const hasLater =
    !!later &&
    (later.duesCashPaise > 0 ||
      later.duesUpiPaise > 0 ||
      later.refundCashPaise > 0 ||
      later.refundUpiPaise > 0);

  return (
    <section className="section-stack" data-testid="pb-day-collection">
      <Panel
        title={copy.title}
        table
        action={
          <a
            href={billingUrl('reports/day-collection/export', {
              date,
              userId: userId || undefined,
            })}
            className={buttonVariants({ variant: 'outline' })}
            download
            data-testid="pb-dc-excel"
          >
            {copy.excel}
          </a>
        }
      >
        <p className="ph-panel-hint">{copy.purpose}</p>
        <div className="ph-toolbar">
          {picker}
          <InputField
            label={copy.date}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            data-testid="pb-dc-date"
          />
          <InputField label={copy.branch} value={branchName} readOnly data-testid="pb-dc-branch" />
          <SelectField
            label={copy.person}
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            data-testid="pb-dc-person"
          >
            <option value="">{copy.everyone}</option>
            {people.map((p) => (
              <option key={p.userId} value={p.userId}>
                {p.name}
              </option>
            ))}
          </SelectField>
        </div>
      </Panel>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {data ? (
        <>
          <div data-testid="pb-dc-cards">
            <StatRow>
              <div className="ph-kpi-cell" data-testid="pb-dc-cash">
                <StatCard
                  label={copy.cards.cash}
                  value={formatPaise(data.totals.cashPaise)}
                  hint={copy.cards.cashHint}
                  icon={<Banknote />}
                  tone="green"
                  money
                />
              </div>
              <div className="ph-kpi-cell" data-testid="pb-dc-upi">
                <StatCard
                  label={copy.cards.upi}
                  value={formatPaise(data.totals.upiPaise)}
                  hint={copy.cards.upiHint}
                  icon={<Smartphone />}
                  tone="green"
                  money
                />
              </div>
              <div className="ph-kpi-cell" data-testid="pb-dc-credit">
                <StatCard
                  label={copy.cards.credit}
                  value={formatPaise(data.totals.creditPaise)}
                  hint={copy.cards.creditHint}
                  icon={<HandCoins />}
                  tone="amber"
                  money
                />
              </div>
              <div className="ph-kpi-cell" data-testid="pb-dc-net">
                <StatCard
                  label={copy.cards.net}
                  value={formatPaise(data.totals.netPaise)}
                  hint={fill(copy.cards.netHint, {
                    sold: formatPaise(data.totals.soldPaise),
                    returns: formatPaise(data.totals.returnedPaise),
                  })}
                  icon={<ReceiptIndianRupee />}
                  money
                />
              </div>
            </StatRow>
          </div>
          {hasLater && later ? (
            <p className="type-small text-muted-foreground" data-testid="pb-dc-later">
              {fill(copy.later, {
                duesCash: formatPaise(later.duesCashPaise),
                duesUpi: formatPaise(later.duesUpiPaise),
                refundCash: formatPaise(later.refundCashPaise),
                refundUpi: formatPaise(later.refundUpiPaise),
                drawer: formatPaise(
                  data.totals.cashPaise + later.duesCashPaise - later.refundCashPaise,
                ),
              })}
            </p>
          ) : null}
          <Panel label={copy.title} table>
            {data.rows.length === 0 ? (
              <p className="type-small text-muted-foreground" data-testid="pb-dc-empty">
                {copy.empty}
              </p>
            ) : (
              <DataTable columns={columns} rows={rows} ariaLabel={copy.title} stackOnPhone />
            )}
          </Panel>
        </>
      ) : null}
    </section>
  );
}
