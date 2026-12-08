import Link from 'next/link';
import type { ReactNode } from 'react';
import { DashboardStockSearch } from '@/components/pharmacy/dashboard/stock-search';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDate } from '@/lib/format-datetime';
import { counterRxHref, COUNTER_HREF } from '@/lib/pharmacy/billing-links';
import type { DashboardAnswer } from '@/lib/pharmacy/dashboard-types';
import { shortRupees, unitWord, weekdayShort } from '@/lib/pharmacy/dashboard-format';
import { doctorLabel } from '@/lib/pharmacy/doctor-name';
import { expiresText } from '@/lib/pharmacy/rx-format';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';
import { cn } from '@/lib/utils';

const copy = staffCopy.pharmacy.dashboard;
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

      {setupOpen && data.setup ? (
        <section className="pd-card" aria-labelledby="pd-setup-title" data-testid="pd-setup">
          <div className="pd-card-head">
            <div>
              <h2 id="pd-setup-title" className="type-section-title">
                {copy.setup.title}
              </h2>
              <p className="type-small text-muted-foreground">{copy.setup.subtitle}</p>
            </div>
            <p className="type-label-strong" data-testid="pd-setup-progress-text">
              {fill(copy.setup.progress, { done: data.setup.done, total: data.setup.total })}
            </p>
          </div>
          <Progress
            value={data.setup.done}
            max={data.setup.total}
            label={copy.setup.progressLabel}
          />
          <ol className="pd-steps">
            {data.setup.steps.map((step, index) => {
              const href = step.done ? null : startHref(step.key);
              return (
                <li
                  key={step.key}
                  className={cn('pd-step', step.done && 'is-done')}
                  data-testid={`pd-step-${step.key}`}
                  data-done={step.done ? 'true' : 'false'}
                >
                  <span className="pd-step-mark" aria-hidden="true">
                    {step.done ? '✓' : index + 1}
                  </span>
                  <span className="pd-step-text">{copy.setup.steps[step.key] ?? step.key}</span>
                  {step.done ? (
                    <span className="type-small text-muted-foreground">{copy.setup.done}</span>
                  ) : href ? (
                    <Link
                      href={href}
                      className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    >
                      {copy.setup.start}
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      {sales ? (
        hasSales ? (
          <div className="pb-tile-grid" data-testid="pd-money">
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
          </div>
        ) : (
          <section className="pd-card" data-testid="pd-no-sales">
            <h2 className="type-section-title">{copy.noSales.title}</h2>
            <p className="type-small text-muted-foreground">{copy.noSales.description}</p>
          </section>
        )
      ) : null}

      <div className="pb-tile-grid" data-testid="pd-cards">
        {sales && hasSales ? (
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
        ) : null}
        {data.prescriptions ? (
          <Card
            testId="pd-card-rx"
            tone={isAdminView ? undefined : 'navy'}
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
        {data.dues ? (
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

      {!isAdminView && gst > 0 ? (
        <Alert tone="info">
          <span data-testid="pd-gst-banner">
            {gst === 1 ? copy.gstBanner.one : fill(copy.gstBanner.many, { n: gst })}
          </span>
        </Alert>
      ) : null}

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
                  href={pharmacyTabHref('medicines')}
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
                      : fill(copy.attention.lowTitleMany, { n: data.attention.lowStockCount })}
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

      <div className="pd-two">
        {data.prescriptions ? (
          <ListCard
            testId="pd-rx-list"
            title={copy.waiting.title}
            subtitle={copy.waiting.subtitle}
            action={
              <Link
                href={pharmacyTabHref('inbox')}
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
              >
                {fill(copy.waiting.seeAll, { n: data.prescriptions.waiting })}
              </Link>
            }
            empty={data.prescriptions.items.length === 0 ? copy.waiting.empty : undefined}
          >
            <ul className="pd-rows">
              {data.prescriptions.items.map((r) => (
                <li key={r.consultationId} className="pd-row" data-testid="pd-rx-row">
                  <div className="pd-row-main">
                    <p className="type-label-strong">{r.patientName}</p>
                    <p className="type-small text-muted-foreground">
                      {[
                        r.token ? fill(copy.waiting.token, { token: r.token }) : null,
                        doctorLabel(r.doctorName),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="pd-row-side">
                    <p className="type-small">
                      {r.medicinesToGive === 1
                        ? copy.waiting.toGiveOne
                        : fill(copy.waiting.toGive, { n: r.medicinesToGive })}
                    </p>
                    <p
                      className={cn(
                        'type-small',
                        r.expiresInDays <= 0 ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {expiresText(r.expiresInDays)}
                    </p>
                  </div>
                  <Link
                    href={canBill ? counterRxHref(r.consultationId) : pharmacyTabHref('inbox')}
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  >
                    {copy.waiting.open}
                  </Link>
                </li>
              ))}
            </ul>
          </ListCard>
        ) : null}

        {data.lowStock ? (
          <ListCard
            testId="pd-low-list"
            title={copy.low.title}
            subtitle={copy.low.subtitle}
            action={
              <Link
                href={pharmacyTabHref('stock')}
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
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
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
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
                      : fill(copy.soon.daysLeft, { n: b.daysLeft })}
                  </p>
                </li>
              ))}
            </ul>
          </ListCard>
        ) : null}
      </div>

      {data.lastDays ? (
        <div className="pd-two">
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
                    aria-label={fill(copy.chart.barLabel, { day: weekdayShort(d.day), amount })}
                  >
                    <span className="pd-bar-value type-small">{amount}</span>
                    <span
                      className={cn('pd-bar-fill', isToday && 'is-today')}
                      style={{ height: `${height}%` }}
                    />
                    <span className="pd-bar-day type-small">{weekdayShort(d.day)}</span>
                  </li>
                );
              })}
            </ol>
          </ListCard>

          {data.topSelling ? (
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
      ) : null}
    </div>
  );
}

function namesText(names: readonly string[], total: number): string {
  const joined = names.join(', ');
  return total > names.length
    ? fill(copy.attention.andMore, { names: joined, k: total - names.length })
    : joined;
}
