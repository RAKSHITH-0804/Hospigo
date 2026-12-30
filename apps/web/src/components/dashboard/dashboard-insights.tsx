'use client';

import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  Check,
  ClipboardList,
  Clock,
  FlaskConical,
  HeartPulse,
  IndianRupee,
  Search,
  Settings,
  ShieldAlert,
  Undo2,
  UserPlus,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { SkeletonBlock } from '@/components/states/skeletons';
import { ActionList } from '@/components/ui/action-list';
import { ActionTiles } from '@/components/ui/action-tiles';
import { BarList } from '@/components/ui/bar-list';
import { Panel, PanelLink } from '@/components/ui/panel';
import { StatCard, type ToneName } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { quickLinksFor } from '@/components/dashboard/quick-links';
import { moduleLinksFor } from '@/components/dashboard/module-links';
import { DonutChart, LineChart } from '@/components/dashboard/charts';
import { EmptyState } from '@/components/states/empty-state';
import { BILLING_MODULE } from '@/config/billing';
import { PHONE_SCREEN_QUERY } from '@/config/layout';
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
  tone,
  money,
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone?: ToneName;
  money?: boolean;
  /** Where the block leads; none when the person may not open that screen. */
  href?: string;
}) {
  return (
    <StatCard
      label={label}
      value={value}
      href={href}
      tone={tone}
      money={money}
      layout="stacked"
      icon={<Icon />}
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

type AttentionItem = {
  key: string;
  text: string;
  href: string;
  tone: ToneName;
  icon: LucideIcon;
};

/** Real things that wait for someone: requests to decide, patients waiting for vitals, long waits. */
function attentionItems(data: DashboardSummary): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (data.pendingApprovals) {
    items.push({
      key: 'requests',
      text: attentionCopy.requests.replace('{n}', String(data.pendingApprovals)),
      href: '/app/billing/refunds',
      tone: 'rose',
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
      items.push({ key, text: text.replace('{n}', String(n)), href, tone: 'rose', icon });
    }
  }
  if (data.vitals?.waiting) {
    items.push({
      key: 'vitals',
      text: attentionCopy.vitals.replace('{n}', String(data.vitals.waiting)),
      href: '/app/opd',
      tone: 'amber',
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
      tone: 'amber',
      icon: AlertTriangle,
    });
  }
  return items;
}

function Attention({ items }: { items: AttentionItem[] }) {
  return (
    <Panel title={attentionCopy.title} className="dash-attention">
      {items.length === 0 ? (
        <EmptyState compact tone="green" icon={<Check />} title={attentionCopy.none} />
      ) : (
        <ActionList
          items={items.map((item) => ({
            key: item.key,
            tone: item.tone,
            icon: <item.icon />,
            text: item.text,
            action: (
              <Link href={item.href} className="ui-panel-link touch-target">
                {attentionCopy.open}
              </Link>
            ),
          }))}
        />
      )}
    </Panel>
  );
}

function watchPhone(changed: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(PHONE_SCREEN_QUERY);
  query.addEventListener?.('change', changed);
  return () => query.removeEventListener?.('change', changed);
}

/** True on a phone-wide screen (false where the screen cannot be asked). */
const usePhone = () =>
  useSyncExternalStore(
    watchPhone,
    () => typeof window.matchMedia === 'function' && window.matchMedia(PHONE_SCREEN_QUERY).matches,
    () => false,
  );

/** The day of one point of a chart ("10 Nov"). */
const shortDay = (d: string) => dayMonth(d);

/**
 * Real numbers for the active branch from /dashboard/summary (counted from stored rows; a block the
 * person may not see is simply not sent). Skeleton while loading, plain message on failure or no data.
 */
export function DashboardInsights({
  allBranches = false,
  permissions = [],
  billingOn = true,
  modules = [],
}: {
  allBranches?: boolean;
  /** The module codes that are on for the branch (for the tiles of a person who works only in one). */
  modules?: readonly string[];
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
  const phone = usePhone();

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
        <StatRow layout="stacked">
          {Array.from({ length: 6 }, (_, i) => (
            <SkeletonBlock key={i} className="dash-skeleton-tile" />
          ))}
        </StatRow>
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
  const quickLinks = quickLinksFor(permissions, billingOn ? [BILLING_MODULE] : []);
  // a person with none of the hospital's links (a pharmacist, a technician) gets their module's own
  const tiles = quickLinks.length
    ? quickLinks.map((l) => {
        const Icon = QUICK_ICONS[l.id];
        return {
          key: l.id,
          href: l.href,
          label: staffCopy.dashboard.links[l.id].title,
          icon: <Icon aria-hidden="true" />,
        };
      })
    : moduleLinksFor(permissions, modules);
  const waiting = s.queue || s.approvals || data.ipd ? attentionItems(data) : null;
  // on a phone what waits for the person comes first; the page order is the reading order
  const attentionFirst = phone && !!waiting?.length;
  const dayRange = {
    startLabel: copy.daysAgo.replace('{n}', String(data.trend.length)),
    endLabel: copy.today,
  };
  return (
    <section className="dash-insights" aria-label={copy.title}>
      {attentionFirst ? <Attention items={waiting} /> : null}
      <StatRow layout="stacked">
        {s.queue ? (
          <Kpi
            label={copy.visitsToday}
            icon={CalendarDays}
            value={data.today.visits}
            href={toQueue}
          />
        ) : null}
        {s.queue ? (
          <Kpi
            label={copy.waiting}
            icon={Clock}
            tone="amber"
            value={data.today.waiting}
            href={toQueue}
          />
        ) : null}
        {s.queue ? (
          <Kpi
            label={copy.completed}
            icon={Check}
            tone="green"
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
            tone="green"
            money
            value={formatPaise(data.today.collectionPaise)}
            href={toReport}
          />
        ) : null}
        {s.vitals && data.vitals ? (
          <Kpi
            label={copy.vitalsWaiting}
            icon={HeartPulse}
            tone="amber"
            value={data.vitals.waiting}
            href={toQueue}
          />
        ) : null}
        {s.doctor && data.doctor ? (
          <>
            <Kpi
              label={copy.myWaiting}
              icon={Clock}
              tone="amber"
              value={data.doctor.myWaiting}
              href={toQueue}
            />
            <Kpi
              label={copy.mySeen}
              icon={Check}
              tone="green"
              value={data.doctor.mySeenToday}
              href={toQueue}
            />
          </>
        ) : null}
        {s.approvals && data.pendingApprovals !== null ? (
          <Kpi
            label={copy.approvals}
            icon={ShieldAlert}
            tone="rose"
            value={data.pendingApprovals}
            href={can('opd.refunds.approve') ? '/app/billing/refunds' : undefined}
          />
        ) : null}
      </StatRow>
      {s.queue && !hasVisits ? (
        <p className="type-label text-muted-foreground">{copy.empty}</p>
      ) : null}
      {tiles.length > 0 ? (
        <section aria-labelledby="home-quick-title" data-testid="home-quick">
          <h2 id="home-quick-title" className="sr-only">
            {staffCopy.dashboard.quickTitle}
          </h2>
          <ActionTiles items={tiles} />
        </section>
      ) : null}
      {s.queue && hasVisits ? (
        <div className="dash-row dash-row-analytics">
          <Panel
            title={copy.visitsTrend}
            hint={copy.visitsTrendCaption}
            action={toQueue ? <PanelLink href={toQueue}>{copy.viewQueue}</PanelLink> : null}
          >
            <LineChart
              values={data.trend.map((t) => t.visits)}
              labels={days}
              titles={dates}
              label={copy.visitsTrend}
              hrefs={data.trend.map((t) => (toReport ? `${toReport}?date=${t.date}` : undefined))}
              {...dayRange}
            />
          </Panel>
          {data.topDoctors.length > 0 ? (
            <Panel title={copy.topDoctors} hint={copy.topDoctorsCaption}>
              <BarList
                label={copy.topDoctors}
                items={data.topDoctors.map((d) => ({
                  key: d.doctorCode,
                  label: d.doctor,
                  value: d.visits,
                  href: toReport
                    ? `${toReport}?doctor=${encodeURIComponent(d.doctorCode)}`
                    : undefined,
                }))}
              />
            </Panel>
          ) : null}
          {s.money && mixTotal > 0 ? (
            <Panel title={copy.paymentMix} hint={copy.paymentMixCaption}>
              <DonutChart
                label={copy.paymentMix}
                total={formatPaise(mixTotal)}
                totalLabel={copy.paymentTotal}
                slices={data.paymentMix.map((m) => ({
                  name: m.mode,
                  value: m.amountPaise,
                  amount: formatPaise(m.amountPaise),
                  href: toReport
                    ? `${toReport}?paymentMode=${encodeURIComponent(m.code)}`
                    : undefined,
                }))}
              />
            </Panel>
          ) : null}
        </div>
      ) : null}
      <div className="dash-row dash-row-bottom">
        {s.queue && hasVisits && s.money ? (
          <Panel
            title={copy.collectionTrend}
            hint={copy.collectionTrendCaption}
            action={
              toReport ? <PanelLink href={toReport}>{copy.collectionReport}</PanelLink> : null
            }
          >
            <LineChart
              values={data.trend.map((t) => t.collectionPaise ?? 0)}
              labels={days}
              titles={dates}
              tipValues={data.trend.map((t) => formatPaise(t.collectionPaise ?? 0))}
              formatTick={shortAmount}
              label={copy.collectionTrend}
              hrefs={data.trend.map((t) => (toReport ? `${toReport}?date=${t.date}` : undefined))}
              {...dayRange}
            />
          </Panel>
        ) : null}
        {waiting && !attentionFirst ? <Attention items={waiting} /> : null}
      </div>
    </section>
  );
}
