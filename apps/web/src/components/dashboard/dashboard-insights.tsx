'use client';

import {
  AlertTriangle,
  BarChart3,
  CircleCheck,
  ClipboardList,
  Clock,
  FlaskConical,
  HeartPulse,
  IndianRupee,
  Search,
  Settings,
  ShieldAlert,
  Stethoscope,
  Undo2,
  UserPlus,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { SkeletonBlock } from '@/components/states/skeletons';
import { StatCard } from '@/components/ui/stat-card';
import { cn } from '@/lib/utils';
import { useEffect, useState } from 'react';
import { quickLinksFor } from '@/components/dashboard/quick-links';
import { BarChart, Donut, LineChart, sliceClass } from '@/components/dashboard/charts';
import { BILLING_MODULE } from '@/config/billing';
import { formatPaise } from '@/config/money';
import { dayMonth, dayMonthYear } from '@/lib/format-datetime';
import { IPD_SETUP_HREF } from '@/lib/ipd/routes';
import { shortRupees } from '@/lib/pharmacy/dashboard-format';
import { staffCopy } from '@/config/staff-copy';
import type { DashboardSummary } from '@/lib/dashboard/types';

const copy = staffCopy.dashboard.insights;

function Kpi({
  label,
  value,
  href,
  icon: Icon,
  tone = 'tone-blue',
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone?: 'tone-blue' | 'tone-green' | 'tone-amber' | 'tone-rose';
  /** Where the block leads; none when the person may not open that screen. */
  href?: string;
}) {
  return (
    <StatCard
      label={label}
      value={value}
      href={href}
      icon={
        <span className={`icon-tile ${tone}`} aria-hidden="true">
          <Icon />
        </span>
      }
    />
  );
}

const QUICK_ICONS: Record<ReturnType<typeof quickLinksFor>[number]['id'], LucideIcon> = {
  register: UserPlus,
  patients: Search,
  queue: ClipboardList,
  refunds: Undo2,
  tests: FlaskConical,
  report: BarChart3,
  settings: Settings,
  profile: UserRound,
};

/** "₹1.5k"; with a minus sign when more was returned than taken that day. */
const shortAmount = (paise: number) => `${paise < 0 ? '-' : ''}₹${shortRupees(Math.abs(paise))}`;

const attentionCopy = staffCopy.dashboard.attention;

/** Real things that wait for someone: requests to decide, patients waiting for vitals, long waits. */
function Attention({ data }: { data: DashboardSummary }) {
  const items: Array<{ key: string; text: string; href: string; tone: string; icon: LucideIcon }> =
    [];
  if (data.pendingApprovals) {
    items.push({
      key: 'requests',
      text: attentionCopy.requests.replace('{n}', String(data.pendingApprovals)),
      href: '/app/billing/refunds',
      tone: 'tone-rose',
      icon: ShieldAlert,
    });
  }
  // inpatient items: the same numbers as the bell and the IPD dashboard
  for (const [key, n, text, href, icon] of [
    [
      'ipdRefunds',
      data.ipd?.refundsToApprove,
      attentionCopy.depositRefunds,
      '/app/ipd/refunds',
      ShieldAlert,
    ],
    [
      'ipdCancellations',
      data.ipd?.cancellationsToApprove,
      attentionCopy.cancellations,
      '/app/ipd/refunds',
      ShieldAlert,
    ],
    [
      'ipdDiscounts',
      data.ipd?.discountsAboveCharges,
      attentionCopy.discountsAbove,
      '/app/ipd',
      AlertTriangle,
    ],
    [
      'ipdVisitFees',
      data.ipd?.visitsWithoutFee,
      attentionCopy.visitsWithoutFee,
      IPD_SETUP_HREF,
      AlertTriangle,
    ],
  ] as const) {
    if (n) {
      items.push({ key, text: text.replace('{n}', String(n)), href, tone: 'tone-rose', icon });
    }
  }
  if (data.vitals?.waiting) {
    items.push({
      key: 'vitals',
      text: attentionCopy.vitals.replace('{n}', String(data.vitals.waiting)),
      href: '/app/opd',
      tone: 'tone-amber',
      icon: HeartPulse,
    });
  }
  if (data.today.longWaiting) {
    items.push({
      key: 'long',
      text: attentionCopy.longWaits
        .replace('{n}', String(data.today.longWaiting))
        .replace('{minutes}', String(data.today.longWaitMinutes)),
      href: '/app/opd',
      tone: 'tone-orange',
      icon: AlertTriangle,
    });
  }
  return (
    <section className="dash-panel">
      <h2 className="type-section-title">{attentionCopy.title}</h2>
      {items.length === 0 ? (
        <p className="type-label text-muted-foreground">{attentionCopy.none}</p>
      ) : (
        <ul className="attention-list">
          {items.map((item) => (
            <li key={item.key} className={`attention-item ${item.tone}`}>
              <span className="attention-text">
                <span className="icon-tile icon-tile-solid">
                  <item.icon aria-hidden="true" />
                </span>
                <span className="type-body font-semibold">{item.text}</span>
              </span>
              <Link href={item.href} className={cn(buttonVariants({ variant: 'outline' }))}>
                {attentionCopy.open}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The day of the month only ("10"): 14 labels of "11-10" cannot fit under 14 bars. */
const shortDay = (d: string) => dayMonth(d);

/**
 * Real numbers for the active branch from /dashboard/summary (counted from stored rows; a block the
 * person may not see is simply not sent). Skeleton while loading, plain message on failure or no data.
 */
export function DashboardInsights({
  allBranches = false,
  permissions = [],
  billingOn = true,
}: {
  allBranches?: boolean;
  /** The Billing module is on for the branch: without it nothing links to the daily collection. */
  billingOn?: boolean;
  /** What the person may open: a block or chart is a link only when its screen is open to them. */
  permissions?: readonly string[];
}) {
  const can = (code: string) => permissions.includes(code);
  const toQueue = can('opd.queue.read') ? '/app/opd' : undefined;
  const toReport = billingOn && can('opd.reports.read') ? '/app/billing/collection' : undefined;
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stopped = false;
    fetch(`/api/staff/dashboard/summary${allBranches ? '?branch=ALL' : ''}`, { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) {
          throw new Error('bad');
        }
        const body = (await r.json()) as DashboardSummary;
        if (!stopped) {
          setData(body);
        }
      })
      .catch(() => {
        if (!stopped) {
          setFailed(true);
        }
      });
    return () => {
      stopped = true;
    };
  }, []);

  if (failed) {
    return (
      <p role="alert" className="dash-notice tone-rose">
        {copy.failed}
      </p>
    );
  }
  if (!data) {
    return (
      <div className="dash-loading" aria-busy="true" aria-label={copy.loading}>
        <div className="dash-stats">
          {Array.from({ length: 4 }, (_, i) => (
            <SkeletonBlock key={i} className="dash-skeleton-tile" />
          ))}
        </div>
        <div className="dash-row">
          <SkeletonBlock className="dash-skeleton-panel" />
          <SkeletonBlock className="dash-skeleton-panel" />
        </div>
      </div>
    );
  }
  const s = data.sections;
  const days = data.trend.map((t) => shortDay(t.date));
  const dates = data.trend.map((t) => dayMonthYear(t.date));
  const mixTotal = data.paymentMix.reduce((a, m) => a + m.amountPaise, 0);
  const hasVisits = data.trend.some((t) => t.visits > 0);
  const busiest = Math.max(1, ...data.topDoctors.map((d) => d.visits));
  const quickLinks = quickLinksFor(permissions, billingOn ? [BILLING_MODULE] : []);
  return (
    <section className="dash-insights" aria-label={copy.title}>
      <div className="dash-stats">
        {s.queue ? (
          <Kpi
            label={copy.visitsToday}
            icon={Stethoscope}
            value={data.today.visits}
            href={toQueue}
          />
        ) : null}
        {s.queue ? (
          <Kpi
            label={copy.waiting}
            icon={Clock}
            tone="tone-amber"
            value={data.today.waiting}
            href={toQueue}
          />
        ) : null}
        {s.queue ? (
          <Kpi
            label={copy.completed}
            icon={CircleCheck}
            tone="tone-green"
            value={data.today.completed}
            href={toQueue}
          />
        ) : null}
        {/* a person with no queue, money or patient-list right (a scan technician, a counter) has no use for it */}
        {s.queue || s.money || can('patients.registry.read') ? (
          <Kpi
            label={copy.registrations}
            icon={Users}
            value={data.today.registrations}
            href={can('patients.registry.read') ? '/app/patients' : undefined}
          />
        ) : null}
        {s.money && data.today.collectionPaise !== null ? (
          <Kpi
            label={copy.collection}
            icon={IndianRupee}
            tone="tone-green"
            value={formatPaise(data.today.collectionPaise)}
            href={toReport}
          />
        ) : null}
        {s.vitals && data.vitals ? (
          <Kpi
            label={copy.vitalsWaiting}
            icon={HeartPulse}
            tone="tone-amber"
            value={data.vitals.waiting}
            href={toQueue}
          />
        ) : null}
        {s.doctor && data.doctor ? (
          <>
            <Kpi
              label={copy.myWaiting}
              icon={Clock}
              tone="tone-amber"
              value={data.doctor.myWaiting}
              href={toQueue}
            />
            <Kpi
              label={copy.mySeen}
              icon={CircleCheck}
              tone="tone-green"
              value={data.doctor.mySeenToday}
              href={toQueue}
            />
          </>
        ) : null}
        {s.approvals && data.pendingApprovals !== null ? (
          <Kpi
            label={copy.approvals}
            icon={ShieldAlert}
            tone="tone-rose"
            value={data.pendingApprovals}
            href={can('opd.refunds.approve') ? '/app/billing/refunds' : undefined}
          />
        ) : null}
      </div>
      {s.queue && !hasVisits ? (
        <p className="type-label text-muted-foreground">{copy.empty}</p>
      ) : null}
      {quickLinks.length > 0 ? (
        <section aria-labelledby="home-quick-title" data-testid="home-quick">
          <h2 id="home-quick-title" className="sr-only">
            {staffCopy.dashboard.quickTitle}
          </h2>
          <div className="dash-quick">
            {quickLinks.map((l, i) => {
              const Icon = QUICK_ICONS[l.id];
              return (
                <Link
                  key={l.id}
                  href={l.href}
                  className={cn(
                    buttonVariants({ variant: i === 0 ? 'default' : 'outline' }),
                    'dash-quick-link',
                  )}
                >
                  <Icon aria-hidden="true" />
                  {staffCopy.dashboard.links[l.id].title}
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}
      {s.queue && hasVisits ? (
        <div className="dash-row dash-row-analytics">
          <div className="chart-card">
            <p>{copy.visitsTrend}</p>
            <p className="chart-caption">{copy.visitsTrendCaption}</p>
            <BarChart
              values={data.trend.map((t) => t.visits)}
              labels={days}
              titles={dates}
              valueLabels={data.trend.map((t) => String(t.visits))}
              label={copy.visitsTrend}
              hrefs={data.trend.map((t) => (toReport ? `${toReport}?date=${t.date}` : undefined))}
            />
          </div>
          {data.topDoctors.length > 0 ? (
            <div className="chart-card">
              <p>{copy.topDoctors}</p>
              <p className="chart-caption">{copy.topDoctorsCaption}</p>
              <ol className="dash-bars">
                {data.topDoctors.map((d) => (
                  <li key={d.doctorCode}>
                    {toReport ? (
                      <Link
                        href={`${toReport}?doctor=${encodeURIComponent(d.doctorCode)}`}
                        className="touch-target flex items-center"
                      >
                        {d.doctor} · {d.visits}
                      </Link>
                    ) : (
                      <span>
                        {d.doctor} · {d.visits}
                      </span>
                    )}
                    <span className="dash-bar-track" aria-hidden="true">
                      <span
                        className="dash-bar-fill"
                        style={{ width: `${(d.visits / busiest) * 100}%` }}
                      />
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          {s.money && mixTotal > 0 ? (
            <div className="chart-card">
              <p>{copy.paymentMix}</p>
              <p className="chart-caption">{copy.paymentMixCaption}</p>
              <div className="chart-donut-row">
                <Donut
                  slices={data.paymentMix.map((m) => ({
                    name: m.mode,
                    value: m.amountPaise,
                    href: toReport
                      ? `${toReport}?paymentMode=${encodeURIComponent(m.code)}`
                      : undefined,
                  }))}
                  label={copy.paymentMix}
                />
                <ul className="chart-legend type-label">
                  {data.paymentMix.map((m, i) => (
                    <li key={m.mode}>
                      <span className={`chart-dot ${sliceClass(i)}`} aria-hidden="true" />
                      {toReport ? (
                        <Link href={`${toReport}?paymentMode=${encodeURIComponent(m.code)}`}>
                          {m.mode} · {formatPaise(m.amountPaise)}
                        </Link>
                      ) : (
                        <>
                          {m.mode} · {formatPaise(m.amountPaise)}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="dash-row dash-row-bottom">
        {s.queue && hasVisits && s.money ? (
          <div className="chart-card">
            <p>{copy.collectionTrend}</p>
            <p className="chart-caption">{copy.collectionTrendCaption}</p>
            <LineChart
              values={data.trend.map((t) => t.collectionPaise ?? 0)}
              labels={days}
              titles={dates}
              valueLabels={data.trend.map((t) => shortAmount(t.collectionPaise ?? 0))}
              tipValues={data.trend.map((t) => formatPaise(t.collectionPaise ?? 0))}
              label={copy.collectionTrend}
              hrefs={data.trend.map((t) => (toReport ? `${toReport}?date=${t.date}` : undefined))}
            />
          </div>
        ) : null}
        {s.queue || s.approvals || data.ipd ? <Attention data={data} /> : null}
      </div>
    </section>
  );
}
