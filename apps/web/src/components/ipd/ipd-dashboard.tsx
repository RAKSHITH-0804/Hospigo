import Link from 'next/link';
import { Activity, BedDouble, Clock, Plus, Users } from 'lucide-react';
import { AdmissionsChart } from '@/components/ipd/admissions-chart';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { IPD_SETUP_HREF } from '@/lib/ipd/routes';
import type { IpdCounts, Rooms } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

type Occupancy = { id: string; name: string; beds: number; used: number };

/** One thing that waits, with where it is done: one page, or the records themselves. */
type Todo = {
  id: string;
  n: number;
  line: string;
  href?: string | null;
  open?: string;
  links?: { href: string; open: string }[];
};

/** Beds and beds in use of each room category that has a bed. */
function occupancyOf(rooms: Rooms): Occupancy[] {
  return rooms.categories
    .map((c) => {
      const beds = rooms.wards.filter((w) => w.categoryId === c.id).flatMap((w) => w.beds);
      return {
        id: c.id,
        name: c.name,
        beds: beds.length,
        used: beds.filter((b) => b.status === 'OCCUPIED').length,
      };
    })
    .filter((c) => c.beds > 0);
}

/** Counts of the branch today, occupancy by room category, and what waits for someone. */
export function IpdDashboard({
  counts,
  rooms,
  roomsFailed = false,
  subtitle,
  canAdmit,
  canReadAdmissions,
}: {
  counts: IpdCounts | null;
  /** Null when this person may not read the rooms: the occupancy table is then left out. */
  rooms: Rooms | null;
  /** The rooms could not be read (not the same as not being allowed to). */
  roomsFailed?: boolean;
  subtitle: string;
  canAdmit: boolean;
  canReadAdmissions: boolean;
}) {
  const copy = staffCopy.ipd.dashboard;
  const occupancy = rooms ? occupancyOf(rooms) : null;
  const board = { href: '/app/ipd/beds', open: copy.openBoard };
  // each patient file with discounts above its charges, for who may open admissions
  const discounted = canReadAdmissions
    ? (counts?.discountAdmissions ?? []).map((a) => ({
        href: `/app/ipd/admissions/${a.id}`,
        open: a.ipNumber,
      }))
    : [];
  const todo: Todo[] = counts
    ? [
        { id: 'waiting', n: counts.waiting, line: copy.waitingLine, ...board },
        { id: 'cleaning', n: counts.cleaning, line: copy.cleaningLine, ...board },
        {
          id: 'refunds',
          n: counts.refundsToApprove ?? 0,
          line: copy.refundsLine,
          href: '/app/ipd/refunds',
          open: copy.openApprovals,
        },
        {
          id: 'cancellations',
          n: counts.cancellationsToApprove ?? 0,
          line: copy.cancellationsLine,
          href: '/app/ipd/refunds',
          open: copy.openApprovals,
        },
        {
          id: 'discounts',
          n: counts.discountsAboveCharges ?? 0,
          line: copy.discountsLine,
          links: discounted,
        },
        {
          id: 'visitFees',
          n: counts.visitsWithoutFee ?? 0,
          line: copy.visitFeesLine,
          href: IPD_SETUP_HREF,
          open: copy.openSetup,
        },
        ...(
          [
            ['orders', counts.ordersPending, counts.ordersPendingFiles, copy.ordersLine],
            ['reports', counts.reportsUnread, counts.reportsUnreadFiles, copy.reportsLine],
            ['notDone', counts.scansNotDone, counts.scansNotDoneFiles, copy.notDoneLine],
          ] as const
        ).map(([id, n, files, line]) => ({
          id,
          n: n ?? 0,
          line,
          links: (files ?? []).map((a) => ({
            href: `/app/ipd/admissions/${a.id}?tab=orders`,
            open: a.ipNumber,
          })),
        })),
        {
          id: 'tally',
          n: counts.tallyDaysToSign ?? 0,
          // a signing doctor's own days open their list; the branch's days have no list to sign for others
          ...(counts.tallyDaysMine
            ? { line: copy.tallyLine, href: '/app/ipd/tally', open: copy.openTally }
            : {
                line: copy.tallyWaitingLine,
                href: canReadAdmissions ? '/app/ipd/admissions' : null,
                open: copy.openAdmissions,
              }),
        },
        {
          id: 'tallyNoSigner',
          n: counts.tallyDaysNoSigner ?? 0,
          line: staffCopy.ipd.visiting.daysNoSigner,
          href: canReadAdmissions ? '/app/ipd/admissions' : null,
          open: copy.openAdmissions,
        },
      ].filter((t) => t.n > 0)
    : [];
  const money = counts?.money
    ? [
        { id: 'deposits', what: copy.depositsTaken, paise: counts.money.depositsPaise },
        { id: 'refunds', what: copy.refundsPaid, paise: counts.money.refundsPaise },
        { id: 'discounts', what: copy.discountsGiven, paise: counts.money.discountsPaise },
      ]
    : null;

  return (
    <div className="section-stack ipd-dashboard">
      <PageHeader
        title={copy.title}
        description={subtitle}
        actions={
          canAdmit ? (
            <Link href="/app/ipd/admissions/new" className={buttonVariants()}>
              <Plus aria-hidden="true" />
              {copy.newAdmission}
            </Link>
          ) : null
        }
      />
      {counts ? null : <Alert tone="danger">{copy.loadError}</Alert>}
      {roomsFailed ? <Alert tone="danger">{copy.roomsError}</Alert> : null}
      {counts ? (
        <StatRow>
          <StatCard
            icon={<BedDouble />}
            label={copy.inUse}
            value={fill(copy.inUseOf, {
              n: String(counts.bedsInUse),
              total: String(counts.bedsInUse + counts.free + counts.cleaning),
            })}
            href="/app/ipd/beds"
          />
          <StatCard
            icon={<BedDouble />}
            tone="green"
            label={copy.free}
            value={counts.free}
            href="/app/ipd/beds"
          />
          <StatCard
            icon={<Users />}
            label={copy.today}
            value={counts.admittedToday}
            href={canReadAdmissions ? '/app/ipd/admissions' : undefined}
          />
          <StatCard
            icon={<Clock />}
            tone="amber"
            label={copy.waiting}
            value={counts.waiting}
            href="/app/ipd/beds"
          />
          <StatCard
            icon={<Activity />}
            tone="amber"
            label={copy.cleaning}
            value={counts.cleaning}
            href="/app/ipd/beds"
          />
        </StatRow>
      ) : null}
      <div className="ipd-dash-wrap">
        <div className="ipd-dash-grid">
          {counts ? (
            <IpdCard title={copy.weekTitle}>
              <AdmissionsChart days={counts.admissionsByDay} />
            </IpdCard>
          ) : null}
          {occupancy ? (
            <IpdCard title={copy.occupancy}>
              {occupancy.length === 0 ? (
                <p className="type-label">{copy.noBeds}</p>
              ) : (
                <DataTable
                  ariaLabel={copy.occupancy}
                  stacksBelow="never"
                  rows={occupancy}
                  columns={[
                    {
                      id: 'name',
                      header: copy.category,
                      // the bar sits under the name: as a column of its own it pushed the % off the card
                      cell: (c) => (
                        <div className="stack-tight">
                          <span>{c.name}</span>
                          <Progress value={c.used} max={c.beds} label={c.name} />
                        </div>
                      ),
                    },
                    { id: 'beds', header: copy.beds, cell: (c) => c.beds, align: 'end' },
                    { id: 'used', header: copy.used, cell: (c) => c.used, align: 'end' },
                    {
                      id: 'share',
                      header: '%',
                      align: 'end',
                      cell: (c) => `${Math.round((c.used / c.beds) * 100)}%`,
                    },
                  ]}
                />
              )}
            </IpdCard>
          ) : null}
          {money ? (
            <IpdCard title={copy.moneyTitle}>
              <DataTable
                ariaLabel={copy.moneyTitle}
                  stacksBelow="never"
                rows={money}
                columns={[
                  { id: 'what', header: copy.moneyItem, cell: (m) => m.what },
                  {
                    id: 'amount',
                    header: copy.moneyAmount,
                    align: 'end',
                    cell: (m) => formatPaise(m.paise),
                  },
                ]}
              />
            </IpdCard>
          ) : null}
          {counts ? (
            <IpdCard title={copy.todo}>
              {todo.length === 0 ? (
                <p className="type-label">{copy.nothing}</p>
              ) : (
                <DataTable
                  ariaLabel={copy.todo}
                  stacksBelow="never"
                  rows={todo}
                  columns={[
                    {
                      id: 'what',
                      header: copy.what,
                      cell: (t) => fill(t.line, { n: String(t.n) }),
                    },
                    {
                      id: 'where',
                      header: copy.where,
                      align: 'end',
                      cell: (t) => (
                        <span className="flex flex-wrap justify-end gap-[var(--space-2)]">
                          {(t.links ?? (t.href ? [{ href: t.href, open: t.open! }] : [])).map(
                            (l) => (
                              <Link key={l.href} href={l.href} className="underline">
                                {l.open}
                              </Link>
                            ),
                          )}
                        </span>
                      ),
                    },
                  ]}
                />
              )}
            </IpdCard>
          ) : null}
        </div>
      </div>
    </div>
  );
}
