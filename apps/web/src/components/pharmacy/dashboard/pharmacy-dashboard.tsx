import { ArrowRight, ClipboardList, FileText, Package, ShoppingCart } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SetupChecklist } from '@/components/pharmacy/dashboard/setup-checklist';
import { DashboardStockSearch } from '@/components/pharmacy/dashboard/stock-search';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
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

type Tone = 'navy' | 'blue' | undefined;

function Card({
  label,
  value,
  hint,
  tone,
  href,
  testId,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: Tone;
  href?: string;
  testId: string;
}) {
  const body = (
    <>
      <span className="pb-tile-label">{label}</span>
      <span className="pb-tile-value">{value}</span>
      {hint ? <span className="pb-tile-hint">{hint}</span> : null}
    </>
  );
  return href ? (
    <Link href={href} className="pb-tile" data-tone={tone} data-testid={testId}>
      {body}
    </Link>
  ) : (
    <div className="pb-tile" data-tone={tone} data-testid={testId}>
      {body}
    </div>
  );
}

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
    <section className="pd-card" aria-labelledby={`${testId}-title`} data-testid={testId}>
      <div className="pd-card-head">
        <div>
          <h2 id={`${testId}-title`} className="type-section-title">
            {title}
          </h2>
          <p className="type-small text-muted-foreground">{subtitle}</p>
        </div>
        {action}
      </div>
      {empty ? <p className="pd-empty type-small text-muted-foreground">{empty}</p> : children}
    </section>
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

  const sideHas = !!(isAdminView && data.attention) || !!data.lastDays;
  const quickActions = [
    data.prescriptions
      ? {
          key: 'rx',
          label: copy.quick.prescriptions,
          href: pharmacyTabHref('inbox'),
          icon: FileText,
        }
      : null,
    canSell
      ? { key: 'sale', label: copy.quick.newSale, href: COUNTER_HREF, icon: ShoppingCart }
      : null,
    data.lowStock || data.expiring
      ? { key: 'stock', label: copy.quick.stock, href: pharmacyTabHref('stock'), icon: Package }
      : null,
    isAdminView && data.attention
      ? {
          key: 'orders',
          label: copy.quick.orders,
          href: pharmacyTabHref('orders'),
          icon: ClipboardList,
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

  const lowSoon = (
    <>
      {data.lowStock ? (
        <ListCard
          testId="pd-low-list"
          title={copy.low.title}
          subtitle={copy.low.subtitle}
          action={
            <Link
              href={pharmacyTabHref('stock')}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {copy.low.action}
            </Link>
          }
          empty={data.lowStock.items.length === 0 ? copy.low.empty : undefined}
        >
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
        </ListCard>
      ) : null}
      {data.expiring ? (
        <ListCard
          testId="pd-soon-list"
          title={copy.soon.title}
          subtitle={fill(copy.soon.subtitle, { days: data.expiring.soonDays })}
          action={
            <Link
              href={pharmacyTabHref('stock')}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {copy.soon.action}
            </Link>
          }
          empty={data.expiring.items.length === 0 ? copy.soon.empty : undefined}
        >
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
        </ListCard>
      ) : null}
    </>
  );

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
              {copy.newSale}
            </Link>
          ) : null
        }
      />

      {!isAdminView ? <DashboardStockSearch /> : null}

      <div className="pb-tile-grid pd-tiles-main" data-testid="pd-cards">
        {sales && !hasSales ? (
          <Card
            testId="pd-no-sales"
            label={copy.cards.salesToday}
            value={formatPaise(sales.totalPaise)}
            hint={copy.noSales.title}
          />
        ) : null}
        {sales && hasSales ? (
          <Card
            testId="pd-card-sales"
            tone="navy"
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
          <Card
            testId="pd-card-rx"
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
          <Card
            testId="pd-card-low"
            label={copy.cards.lowStock}
            value={data.lowStock.count}
            hint={copy.cards.lowStockHint}
            href={pharmacyTabHref('stock')}
          />
        ) : null}
        {data.expiring ? (
          <Card
            testId="pd-card-expiring"
            label={copy.cards.expiring}
            value={data.expiring.count}
            hint={fill(copy.cards.expiringHint, { days: data.expiring.soonDays })}
            href={pharmacyTabHref('stock')}
          />
        ) : null}
        {!sales && data.dues ? (
          <Card
            testId="pd-card-owed"
            label={copy.cards.owed}
            value={formatPaise(data.dues.duePaise)}
            hint={
              data.dues.customers === 1
                ? copy.cards.owedHintOne
                : fill(copy.cards.owedHint, { n: data.dues.customers })
            }
            href={pharmacyTabHref('dues')}
          />
        ) : null}
      </div>

      {sales || (sales && data.dues) || data.stockValuePaise !== undefined ? (
        <div className="pb-tile-grid pd-tiles-extra" data-testid="pd-money">
          {sales && hasSales ? (
            <>
              <Card
                testId="pd-card-cash"
                label={copy.cards.cash}
                value={formatPaise(sales.cashPaise)}
                hint={copy.cards.takenToday}
              />
              <Card
                testId="pd-card-upi"
                label={copy.cards.upi}
                value={formatPaise(sales.upiPaise)}
                hint={copy.cards.takenToday}
              />
              <Card
                testId="pd-card-credit"
                label={copy.cards.onCredit}
                value={formatPaise(sales.creditPaise)}
                hint={copy.cards.onCreditHint}
              />
              <Card
                testId="pd-card-returned"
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
          {sales && data.dues ? (
            <Card
              testId="pd-card-owed"
              label={copy.cards.owed}
              value={formatPaise(data.dues.duePaise)}
              hint={
                data.dues.customers === 1
                  ? copy.cards.owedHintOne
                  : fill(copy.cards.owedHint, { n: data.dues.customers })
              }
              href={pharmacyTabHref('dues')}
            />
          ) : null}
          {data.stockValuePaise !== undefined ? (
            <Card
              testId="pd-card-stock-value"
              label={copy.cards.stockValue}
              value={
                data.stockValuePaise > 0
                  ? formatPaise(data.stockValuePaise)
                  : copy.cards.stockValueNone
              }
              hint={data.stockValuePaise > 0 ? copy.cards.stockValueHint : undefined}
            />
          ) : null}
        </div>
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

      <div className="pd-main">
        <div className="pd-col">
          {data.prescriptions ? (
            <ListCard
              testId="pd-rx-list"
              title={copy.waiting.title}
              subtitle={copy.waiting.subtitle}
              action={
                <Link
                  href={pharmacyTabHref('inbox')}
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                >
                  {fill(copy.waiting.seeAll, { n: data.prescriptions.waiting })}
                </Link>
              }
              empty={data.prescriptions.items.length === 0 ? copy.waiting.empty : undefined}
            >
              <DataTable
                columns={rxColumns}
                rows={data.prescriptions.items.map((r) => ({ ...r, id: r.consultationId }))}
                ariaLabel={copy.waiting.title}
                stackOnPhone
                // six short columns fit the main column of a laptop; a phone's box is still too narrow for them
                stacksBelow="tight"
              />
            </ListCard>
          ) : null}
          <section
            className="pd-card pd-quick"
            aria-labelledby="pd-quick-title"
            data-testid="pd-quick"
          >
            <h2 id="pd-quick-title" className="type-section-title">
              {copy.quick.title}
            </h2>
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
            {quickActions.length > 0 ? (
              <div className="pd-quick-grid">
                {quickActions.map((a) => (
                  <Link key={a.key} href={a.href} className="pd-quick-link">
                    <a.icon aria-hidden="true" className="pd-quick-icon" />
                    <span className="type-label-strong">{a.label}</span>
                    <ArrowRight aria-hidden="true" className="pd-quick-arrow" />
                  </Link>
                ))}
              </div>
            ) : null}
          </section>
        </div>
        {sideHas || data.lowStock || data.expiring ? (
          <div className="pd-col">
            {isAdminView && data.attention ? (
              <ListCard
                testId="pd-attention"
                title={copy.attention.title}
                subtitle={copy.attention.subtitle}
                empty={
                  data.attention.missingGst === 0 &&
                  data.attention.lowStockCount === 0 &&
                  data.attention.expiringCount === 0
                    ? copy.attention.none
                    : undefined
                }
              >
                <ul className="pd-rows">
                  {data.attention.missingGst > 0 ? (
                    <li className="pd-row" data-testid="pd-attention-gst">
                      <div className="pd-row-main">
                        <p className="type-label-strong">
                          {data.attention.missingGst === 1
                            ? copy.attention.gstTitleOne
                            : fill(copy.attention.gstTitleMany, { n: data.attention.missingGst })}
                        </p>
                        <p className="type-small text-muted-foreground">{copy.attention.gstHint}</p>
                      </div>
                      <Link
                        href={MISSING_GST_HREF}
                        className={buttonVariants({ variant: 'outline', size: 'sm' })}
                      >
                        {copy.attention.gstAction}
                      </Link>
                    </li>
                  ) : null}
                  {data.attention.lowStockCount > 0 ? (
                    <li className="pd-row" data-testid="pd-attention-low">
                      <div className="pd-row-main">
                        <p className="type-label-strong">
                          {data.attention.lowStockCount === 1
                            ? copy.attention.lowTitleOne
                            : fill(copy.attention.lowTitleMany, {
                                n: data.attention.lowStockCount,
                              })}
                        </p>
                        <p className="type-small text-muted-foreground">
                          {namesText(data.attention.lowStockNames, data.attention.lowStockCount)}
                        </p>
                      </div>
                      <Link
                        href={pharmacyTabHref('orders')}
                        className={buttonVariants({ variant: 'outline', size: 'sm' })}
                      >
                        {copy.attention.lowAction}
                      </Link>
                    </li>
                  ) : null}
                  {data.attention.expiringCount > 0 ? (
                    <li className="pd-row" data-testid="pd-attention-expiring">
                      <div className="pd-row-main">
                        <p className="type-label-strong">
                          {fill(
                            data.attention.expiringCount === 1
                              ? copy.attention.expTitleOne
                              : copy.attention.expTitleMany,
                            { n: data.attention.expiringCount, days: soonDays },
                          )}
                        </p>
                        <p className="type-small text-muted-foreground">
                          {namesText(data.attention.expiringNames, data.attention.expiringCount)}
                        </p>
                      </div>
                      <Link
                        href={pharmacyTabHref('stock')}
                        className={buttonVariants({ variant: 'outline', size: 'sm' })}
                      >
                        {copy.attention.expAction}
                      </Link>
                    </li>
                  ) : null}
                </ul>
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
                    const height = Math.max(
                      4,
                      Math.round((Math.max(d.netPaise, 0) / maxBar) * 100),
                    );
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
            {sideHas ? null : lowSoon}
          </div>
        ) : null}
      </div>

      <div className="pd-two">
        {sideHas ? lowSoon : null}
        {data.lastDays && data.topSelling ? (
          <ListCard
            testId="pd-top"
            title={copy.top.title}
            subtitle={copy.top.subtitle}
            empty={data.topSelling.length === 0 ? copy.top.empty : undefined}
          >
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
