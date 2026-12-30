import {
  Activity,
  BarChart3,
  CalendarClock,
  ClipboardList,
  CreditCard,
  FileText,
  IndianRupee,
  Package,
  Percent,
  Plus,
  RotateCcw,
  ShoppingCart,
  Smartphone,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SetupChecklist } from '@/components/pharmacy/dashboard/setup-checklist';
import { DashboardStockSearch } from '@/components/pharmacy/dashboard/stock-search';
import { ActionList, type ActionRow } from '@/components/ui/action-list';
import { ActionTiles } from '@/components/ui/action-tiles';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { Panel, PanelLink } from '@/components/ui/panel';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { EmptyState } from '@/components/states/empty-state';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { dayMonth, dayMonthYear, formatDate } from '@/lib/format-datetime';
import { counterRxHref, COUNTER_HREF } from '@/lib/pharmacy/billing-links';
import type { DashboardAnswer } from '@/lib/pharmacy/dashboard-types';
import { shortRupees, unitWord, weekdayShort } from '@/lib/pharmacy/dashboard-format';
import { doctorLabel } from '@/lib/pharmacy/doctor-name';
import { expiresText } from '@/lib/pharmacy/rx-format';
import { MISSING_GST_HREF, pharmacyTabHref } from '@/lib/pharmacy/tab-link';
import { cn } from '@/lib/utils';
import { oneIfOne } from '@/lib/pharmacy/plural';

const copy = staffCopy.pharmacy.dashboard;
const longDayText = (day: string) => `${weekdayShort(day)} ${dayMonthYear(day)}`;
const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((t, [k, v]) => t.replaceAll(`{${k}}`, String(v)), text);

/** A titled panel of the dashboard: a quiet sentence stands in for an empty list. */
function ListCard({
  title,
  subtitle,
  action,
  empty,
  children,
  testId,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
  empty?: string;
  children?: ReactNode;
  testId: string;
}) {
  return (
    <Panel title={title} hint={subtitle} action={action} testId={testId} className="pd-panel">
      {empty ? <EmptyState compact title={empty} /> : children}
    </Panel>
  );
}

/** The column names above a list of rows (the rows say the same in words for a screen reader). */
function ListHead({ left, right }: { left: string; right: string }) {
  return (
    <div className="pd-list-head" aria-hidden="true">
      <span>{left}</span>
      <span>{right}</span>
    </div>
  );
}

/**
 * The Pharmacy dashboard. ONE view for every role: a block shows only when the API sent it (the API sends a block only to
 * a person who may see it). The Pharmacist gets the daily-work blocks; the Pharmacy Admin, Admin and Super Admin also get
 * the money, set-up and attention blocks. A friendly sentence stands in for an empty list, never a row of zeros.
 */
export function PharmacyDashboard({
  data,
  displayName,
  branchName,
  hour,
  dateText,
  canSell,
  canBill,
  canOpenStaff,
  canReports = false,
}: {
  data: DashboardAnswer;
  displayName: string;
  branchName: string;
  /** The hour of the day in the hospital's time zone (decides the greeting). */
  hour: number;
  /** "Tuesday 8 December 2026", in the hospital's time zone. */
  dateText: string;
  /** May make a bill (the New sale button). */
  canSell: boolean;
  /** May bill a prescription (Open goes straight to the counter). */
  canBill: boolean;
  /** May open the staff list (the last set-up step links to it). */
  canOpenStaff: boolean;
  /** May open the pharmacy reports (a shortcut). */
  canReports?: boolean;
}) {
  const isAdminView = data.sales !== undefined || data.setup !== undefined;
  const firstName = displayName.trim().split(/\s+/)[0] ?? displayName;
  const greeting =
    hour < 12 ? copy.greeting.morning : hour < 17 ? copy.greeting.afternoon : copy.greeting.evening;
  const title = isAdminView ? copy.adminTitle : fill(greeting, { name: firstName });
  const subtitle = isAdminView
    ? fill(copy.adminSubtitle, { branch: branchName, date: dateText })
    : fill(copy.pharmacistSubtitle, { branch: branchName });
  const sales = data.sales;
  const soonDays = data.expiring?.soonDays ?? data.attention?.soonDays ?? 0;
  const hasSales = !!sales && (sales.bills > 0 || sales.returnedPaise > 0);
  const setupOpen = !!data.setup && data.setup.done < data.setup.total;
  const gst = data.missingGst ?? 0;

  const startHref = (key: string): string | null => {
    switch (key) {
      case 'profile':
        return '/app/settings/pharmacy-profile';
      case 'licences':
        return '/app/settings/pharmacy-licences';
      case 'suppliers':
        return pharmacyTabHref('suppliers');
      case 'medicines':
        return pharmacyTabHref('medicines');
      case 'openingStock':
        return pharmacyTabHref('opening');
      case 'access':
        return canOpenStaff ? '/app/administration/staff' : null;
      default:
        return null;
    }
  };

  const maxBar = Math.max(1, ...(data.lastDays ?? []).map((d) => Math.max(d.netPaise, 0)));
  const anyBar = (data.lastDays ?? []).some((d) => d.netPaise > 0);

  const quickActions = [
    data.prescriptions
      ? {
          key: 'rx',
          label: copy.quick.prescriptions,
          href: pharmacyTabHref('inbox'),
          icon: <FileText aria-hidden="true" />,
        }
      : null,
    canSell
      ? {
          key: 'sale',
          label: copy.quick.newSale,
          href: COUNTER_HREF,
          icon: <ShoppingCart aria-hidden="true" />,
        }
      : null,
    data.lowStock || data.expiring
      ? {
          key: 'stock',
          label: copy.quick.stock,
          href: pharmacyTabHref('stock'),
          icon: <Package aria-hidden="true" />,
        }
      : null,
    isAdminView && data.attention
      ? {
          key: 'orders',
          label: copy.quick.orders,
          href: pharmacyTabHref('orders'),
          icon: <ClipboardList aria-hidden="true" />,
        }
      : null,
    canReports
      ? {
          key: 'reports',
          label: copy.quick.reports,
          href: pharmacyTabHref('reports'),
          icon: <BarChart3 aria-hidden="true" />,
        }
      : null,
  ].filter((a): a is NonNullable<typeof a> => a !== null);
  const rxColumns: DataTableColumn<
    NonNullable<DashboardAnswer['prescriptions']>['items'][number] & { id: string }
  >[] = [
    { id: 'patient', header: copy.table.patient, cell: (r) => <strong>{r.patientName}</strong> },
    {
      id: 'token',
      header: copy.table.token,
      cell: (r) => r.token ?? copy.table.none,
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
      header: copy.table.items,
      cell: (r) =>
        r.medicinesToGive === 1
          ? copy.waiting.toGiveOne
          : fill(copy.waiting.toGive, { n: r.medicinesToGive }),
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
      id: 'action',
      header: copy.table.action,
      cell: (r) => (
        <Link
          href={canBill ? counterRxHref(r.consultationId) : pharmacyTabHref('inbox')}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
          data-testid="pd-rx-row"
        >
          {copy.waiting.open}
        </Link>
      ),
    },
  ];

  const lowList = data.lowStock ? (
    <ListCard
      testId="pd-low-list"
      title={copy.low.title}
      subtitle={copy.low.subtitle}
      action={<PanelLink href={pharmacyTabHref('stock')}>{copy.low.action}</PanelLink>}
      empty={data.lowStock.items.length === 0 ? copy.low.empty : undefined}
    >
      <div className="pd-list">
        <ListHead left={copy.table.medicine} right={copy.table.onHand} />
        <ul className="pd-rows">
          {data.lowStock.items.map((m) => (
            <li key={m.medicineId} className="pd-row" data-testid="pd-low-row">
              <div className="pd-row-main">
                <p className="type-label-strong">{m.name}</p>
                <p className="type-small text-muted-foreground">
                  {fill(copy.low.level, { n: m.reorderLevel })}
                </p>
              </div>
              <p className="type-label-strong text-destructive">
                {fill(copy.low.left, { n: m.onHand })}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </ListCard>
  ) : null;

  const soonList = data.expiring ? (
    <ListCard
      testId="pd-soon-list"
      title={copy.soon.title}
      subtitle={fill(copy.soon.subtitle, { days: data.expiring.soonDays })}
      action={<PanelLink href={pharmacyTabHref('stock')}>{copy.soon.action}</PanelLink>}
      empty={data.expiring.items.length === 0 ? copy.soon.empty : undefined}
    >
      <div className="pd-list">
        <ListHead left={copy.table.medicine} right={copy.table.expiry} />
        <ul className="pd-rows">
          {data.expiring.items.map((b) => (
            <li
              key={`${b.medicineName}-${b.batchNumber}`}
              className="pd-row"
              data-testid="pd-soon-row"
            >
              <div className="pd-row-main">
                <p className="type-label-strong">{b.medicineName}</p>
                <p className="type-small text-muted-foreground">
                  {fill(copy.soon.batch, {
                    batch: b.batchNumber,
                    date: formatDate(b.expiryDate),
                    units: b.units,
                  })}
                </p>
              </div>
              <p
                className={cn(
                  'type-label-strong',
                  b.daysLeft < 0 ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                {b.daysLeft < 0
                  ? copy.soon.expired
                  : oneIfOne(fill(copy.soon.daysLeft, { n: b.daysLeft }), b.daysLeft)}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </ListCard>
  ) : null;

  const attention = isAdminView ? data.attention : undefined;
  const attentionRows: ActionRow[] = [];
  if (attention && attention.missingGst > 0) {
    attentionRows.push({
      key: 'gst',
      testId: 'pd-attention-gst',
      icon: <Percent />,
      tone: 'blue',
      text: (
        <>
          <strong>
            {attention.missingGst === 1
              ? copy.attention.gstTitleOne
              : fill(copy.attention.gstTitleMany, { n: attention.missingGst })}
          </strong>
          <small>{copy.attention.gstHint}</small>
        </>
      ),
      action: <PanelLink href={MISSING_GST_HREF}>{copy.attention.gstAction}</PanelLink>,
    });
  }
  if (attention && attention.lowStockCount > 0) {
    attentionRows.push({
      key: 'low',
      testId: 'pd-attention-low',
      icon: <Activity />,
      tone: 'amber',
      text: (
        <>
          <strong>
            {attention.lowStockCount === 1
              ? copy.attention.lowTitleOne
              : fill(copy.attention.lowTitleMany, { n: attention.lowStockCount })}
          </strong>
          <small>{namesText(attention.lowStockNames, attention.lowStockCount)}</small>
        </>
      ),
      action: <PanelLink href={pharmacyTabHref('orders')}>{copy.attention.lowAction}</PanelLink>,
    });
  }
  if (attention && attention.expiringCount > 0) {
    attentionRows.push({
      key: 'expiring',
      testId: 'pd-attention-expiring',
      icon: <CalendarClock />,
      tone: 'rose',
      text: (
        <>
          <strong>
            {fill(
              attention.expiringCount === 1
                ? copy.attention.expTitleOne
                : copy.attention.expTitleMany,
              { n: attention.expiringCount, days: soonDays },
            )}
          </strong>
          <small>{namesText(attention.expiringNames, attention.expiringCount)}</small>
        </>
      ),
      action: <PanelLink href={pharmacyTabHref('stock')}>{copy.attention.expAction}</PanelLink>,
    });
  }

  const owedCard =
    data.dues !== undefined ? (
      <StatCard
        testId="pd-card-owed"
        money
        tone="amber"
        icon={<Wallet />}
        label={copy.cards.owed}
        value={formatPaise(data.dues.duePaise)}
        hint={
          data.dues.customers === 1
            ? copy.cards.owedHintOne
            : fill(copy.cards.owedHint, { n: data.dues.customers })
        }
        href={pharmacyTabHref('dues')}
      />
    ) : null;

  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={title}
        description={subtitle}
        actions={
          canSell ? (
            <Link
              href={COUNTER_HREF}
              className={buttonVariants({ variant: 'default' })}
              data-testid="pb-new-sale-link"
            >
              <Plus aria-hidden="true" />
              {copy.newSale}
            </Link>
          ) : null
        }
      />

      {!isAdminView ? <DashboardStockSearch /> : null}

      <div data-testid="pd-cards">
        <StatRow>
          {sales && !hasSales ? (
            <StatCard
              testId="pd-no-sales"
              money
              tone="green"
              icon={<IndianRupee />}
              label={copy.cards.salesToday}
              value={formatPaise(sales.totalPaise)}
              hint={copy.noSales.title}
            />
          ) : null}
          {sales && hasSales ? (
            <StatCard
              testId="pd-card-sales"
              money
              tone="green"
              icon={<IndianRupee />}
              label={copy.cards.salesToday}
              value={formatPaise(sales.totalPaise)}
              hint={
                sales.bills === 1
                  ? copy.cards.salesHintOne
                  : fill(copy.cards.salesHint, { n: sales.bills })
              }
            />
          ) : null}
          {data.prescriptions ? (
            <StatCard
              testId="pd-card-rx"
              icon={<FileText />}
              label={copy.cards.prescriptions}
              value={data.prescriptions.waiting}
              hint={
                isAdminView
                  ? copy.cards.prescriptionsHintAdmin
                  : copy.cards.prescriptionsHintPharmacist
              }
              href={pharmacyTabHref('inbox')}
            />
          ) : null}
          {data.lowStock ? (
            <StatCard
              testId="pd-card-low"
              tone="amber"
              icon={<Activity />}
              label={copy.cards.lowStock}
              value={data.lowStock.count}
              hint={copy.cards.lowStockHint}
              href={pharmacyTabHref('stock')}
            />
          ) : null}
          {data.expiring ? (
            <StatCard
              testId="pd-card-expiring"
              tone="rose"
              icon={<CalendarClock />}
              label={copy.cards.expiring}
              value={data.expiring.count}
              hint={fill(copy.cards.expiringHint, { days: data.expiring.soonDays })}
              href={pharmacyTabHref('stock')}
            />
          ) : null}
          {!sales ? owedCard : null}
        </StatRow>
      </div>

      {sales || data.stockValuePaise !== undefined ? (
        <div data-testid="pd-money">
          <StatRow layout="stacked">
            {sales && hasSales ? (
              <>
                <StatCard
                  testId="pd-card-cash"
                  money
                  tone="green"
                  icon={<Wallet />}
                  label={copy.cards.cash}
                  value={formatPaise(sales.cashPaise)}
                  hint={copy.cards.takenToday}
                />
                <StatCard
                  testId="pd-card-upi"
                  money
                  icon={<Smartphone />}
                  label={copy.cards.upi}
                  value={formatPaise(sales.upiPaise)}
                  hint={copy.cards.takenToday}
                />
                <StatCard
                  testId="pd-card-credit"
                  money
                  tone="amber"
                  icon={<CreditCard />}
                  label={copy.cards.onCredit}
                  value={formatPaise(sales.creditPaise)}
                  hint={copy.cards.onCreditHint}
                />
                <StatCard
                  testId="pd-card-returned"
                  money
                  tone="rose"
                  icon={<RotateCcw />}
                  label={copy.cards.returned}
                  value={formatPaise(sales.returnedPaise)}
                  hint={
                    sales.returnCount === 1
                      ? copy.cards.returnedHintOne
                      : fill(copy.cards.returnedHint, { n: sales.returnCount })
                  }
                />
              </>
            ) : null}
            {sales ? owedCard : null}
            {data.stockValuePaise !== undefined ? (
              <StatCard
                testId="pd-card-stock-value"
                money
                tone="violet"
                icon={<Package />}
                label={copy.cards.stockValue}
                value={
                  data.stockValuePaise > 0
                    ? formatPaise(data.stockValuePaise)
                    : copy.cards.stockValueNone
                }
                hint={data.stockValuePaise > 0 ? copy.cards.stockValueHint : undefined}
              />
            ) : null}
          </StatRow>
        </div>
      ) : null}

      {quickActions.length > 0 ? (
        <nav className="pd-hub" aria-label={copy.quick.title} data-testid="pd-quick">
          <ActionTiles items={quickActions} plain />
        </nav>
      ) : null}

      {data.negativeStock && data.negativeStock.medicines > 0 ? (
        <Alert tone="warning">
          <div className="pd-negative" data-testid="pd-negative">
            <div>
              <p className="type-label-strong">
                {data.negativeStock.medicines === 1
                  ? copy.negative.one
                  : fill(copy.negative.many, { n: data.negativeStock.medicines })}
              </p>
              <p className="type-small">{copy.negative.hint}</p>
            </div>
            <Link
              href={`${pharmacyTabHref('stock')}&filter=negative`}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {copy.negative.action}
            </Link>
          </div>
        </Alert>
      ) : null}

      {!isAdminView && gst > 0 ? (
        <Alert tone="info">
          <span data-testid="pd-gst-banner">
            {gst === 1 ? copy.gstBanner.one : fill(copy.gstBanner.many, { n: gst })}
          </span>
        </Alert>
      ) : null}

      {setupOpen && data.setup ? (
        <SetupChecklist
          scope={branchName}
          steps={data.setup.steps.map((step) => ({
            key: step.key,
            done: step.done,
            href: step.done ? null : startHref(step.key),
          }))}
        />
      ) : null}

      {data.prescriptions ? (
        <Panel
          table
          className="pd-panel"
          testId="pd-rx-list"
          title={copy.waiting.title}
          hint={copy.waiting.subtitle}
          action={
            <PanelLink href={pharmacyTabHref('inbox')}>
              {fill(copy.waiting.seeAll, { n: data.prescriptions.waiting })}
            </PanelLink>
          }
        >
          {data.prescriptions.items.length === 0 ? (
            <EmptyState compact title={copy.waiting.empty} />
          ) : (
            <DataTable
              columns={rxColumns}
              rows={data.prescriptions.items.map((r) => ({ ...r, id: r.consultationId }))}
              ariaLabel={copy.waiting.title}
              stackOnPhone
              // six short columns fit a laptop; a phone's box is still too narrow for them
              stacksBelow="tight"
            />
          )}
        </Panel>
      ) : null}

      {attention || data.lastDays ? (
        <div className="pd-grid">
          {attention ? (
            <ListCard
              testId="pd-attention"
              title={copy.attention.title}
              subtitle={copy.attention.subtitle}
              empty={attentionRows.length === 0 ? copy.attention.none : undefined}
            >
              <ActionList items={attentionRows} />
            </ListCard>
          ) : null}
          {data.lastDays ? (
            <ListCard
              testId="pd-chart"
              title={copy.chart.title}
              subtitle={copy.chart.subtitle}
              empty={anyBar ? undefined : copy.chart.empty}
            >
              <ol className="pd-bars" aria-label={copy.chart.title}>
                {data.lastDays.map((d, i, all) => {
                  const isToday = i === all.length - 1;
                  const height = Math.max(4, Math.round((Math.max(d.netPaise, 0) / maxBar) * 100));
                  const amount = shortRupees(d.netPaise);
                  return (
                    <li
                      key={d.day}
                      className="pd-bar"
                      aria-label={fill(copy.chart.barLabel, { day: longDayText(d.day), amount })}
                      title={fill(copy.chart.barLabel, { day: longDayText(d.day), amount })}
                    >
                      <span className="pd-bar-value type-small">{amount}</span>
                      <span
                        className={cn('pd-bar-fill', isToday && 'is-today')}
                        style={{ height: `${height}%` }}
                      />
                      <span className="pd-bar-day type-small">
                        {weekdayShort(d.day)}
                        <br />
                        {dayMonth(d.day)}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </ListCard>
          ) : null}
        </div>
      ) : null}

      <div className="pd-grid">
        {lowList}
        {soonList}
        {data.lastDays && data.topSelling ? (
          <ListCard
            testId="pd-top"
            title={copy.top.title}
            subtitle={copy.top.subtitle}
            empty={data.topSelling.length === 0 ? copy.top.empty : undefined}
          >
            <div className="pd-list">
              <ListHead left={copy.table.medicine} right={copy.table.amount} />
              <ul className="pd-rows">
                {data.topSelling.map((t) => (
                  <li key={t.name} className="pd-row" data-testid="pd-top-row">
                    <div className="pd-row-main">
                      <p className="type-label-strong">{t.name}</p>
                      <p className="type-small text-muted-foreground">
                        {t.quantityUnits} {unitWord(t.unit, t.quantityUnits)}
                      </p>
                    </div>
                    <p className="type-label-strong">{formatPaise(t.amountPaise)}</p>
                  </li>
                ))}
              </ul>
            </div>
          </ListCard>
        ) : null}
      </div>
    </div>
  );
}

function namesText(names: readonly string[], total: number): string {
  const joined = names.join(', ');
  return total > names.length
    ? fill(copy.attention.andMore, { names: joined, k: total - names.length })
    : joined;
}
