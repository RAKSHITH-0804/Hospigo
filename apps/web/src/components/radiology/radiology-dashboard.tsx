import {
  Activity,
  Check,
  ClipboardList,
  Clock,
  FileText,
  RefreshCw,
  ScanLine,
  ScanSearch,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Panel, PanelLink } from '@/components/ui/panel';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { DetailsList } from '@/components/ui/workspace';
import { EmptyState } from '@/components/states/empty-state';
import type { ReactNode } from 'react';
import { formatPaise } from '@/config/money';
import { INVESTIGATIONS_HREF } from '@/config/investigations';
import { RADIOLOGY_HOME_HREF } from '@/config/modules/radiology';
import { RADIOLOGY_PERMISSION as P } from '@/config/radiology-permissions';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import type { RadiologyHome } from '@/lib/radiology/types';

const copy = staffCopy.radiology.home;
const kinds = staffCopy.radiology.consumableKinds;

/**
 * The Radiology dashboard. Every block is drawn only when the API sent it (it sends a block only to a person who may
 * see it), and a link is given only when the person may open that page. Real numbers only: no placeholder tiles.
 */
export function RadiologyDashboard({
  data,
  permissions,
}: {
  data: RadiologyHome;
  permissions: readonly string[];
}) {
  const may = (code: string) => permissions.includes(code);
  const { pendingOrders, lowStock, catalogue, work, totals } = data;
  const empty = !pendingOrders && !lowStock && !catalogue && !work && !totals;
  // the places to go from here, each one only for a person who may open it
  const links: Array<{ href: string; label: string; icon: ReactNode }> = [];
  if (pendingOrders && may(P.ordersRead) && may(P.billsCollect)) {
    links.push({ href: INVESTIGATIONS_HREF, label: copy.pending.open, icon: <ClipboardList /> });
  }
  if (may(P.statusRead)) {
    links.push({
      href: `${INVESTIGATIONS_HREF}?tab=status`,
      label: copy.work.openStatus,
      icon: <Activity />,
    });
  }
  if (work && may(P.worklistRead)) {
    links.push({
      href: `${RADIOLOGY_HOME_HREF}/worklist`,
      label: copy.work.openWorklist,
      icon: <ScanLine />,
    });
  }
  if (work && may(P.reportUpload)) {
    links.push({
      href: `${RADIOLOGY_HOME_HREF}/reports`,
      label: copy.work.openReports,
      icon: <FileText />,
    });
  }

  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          // the page is read again by going to it again: no script of its own
          <Link href={RADIOLOGY_HOME_HREF} className={buttonVariants({ variant: 'outline' })}>
            <RefreshCw aria-hidden="true" className="size-[var(--size-icon-menu)]" />
            {copy.work.refresh}
          </Link>
        }
      />
      {empty ? <EmptyState title={copy.nothing} /> : null}
      {pendingOrders || work ? (
        <div className="section-stack">
          <div data-testid="radiology-tiles">
            <StatRow>
              {pendingOrders ? (
                <>
                  <StatCard
                    label={copy.pending.scans}
                    value={pendingOrders.scans}
                    icon={<ClipboardList />}
                    tone="amber"
                  />
                  <StatCard
                    label={copy.pending.visits}
                    value={pendingOrders.visits}
                    icon={<Users />}
                  />
                </>
              ) : null}
              {work ? (
                <>
                  <StatCard
                    label={copy.work.toScan}
                    value={work.toScan}
                    icon={<Clock />}
                    tone="amber"
                  />
                  <StatCard
                    label={copy.work.inProgress}
                    value={work.inProgress}
                    icon={<ScanSearch />}
                  />
                  <StatCard
                    label={copy.work.toReport}
                    value={work.toReport}
                    icon={<FileText />}
                    tone="amber"
                  />
                  <StatCard
                    label={copy.work.reportedToday}
                    value={work.reportedToday}
                    icon={<Check />}
                    tone="green"
                  />
                </>
              ) : null}
            </StatRow>
          </div>
          <p className="type-small text-muted-foreground">{copy.tilesHint}</p>
        </div>
      ) : null}
      {links.length > 0 ? (
        <Panel title={copy.openTitle}>
          <ul className="rad-hub">
            {links.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={buttonVariants({ variant: 'outline' })}>
                  <span aria-hidden="true" className="contents">
                    {link.icon}
                  </span>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <div className="rad-panels">
        {totals ? (
          <Panel
            title={copy.totals.title}
            action={
              may(P.reportsRead) ? (
                <PanelLink href={`${RADIOLOGY_HOME_HREF}/totals`}>{copy.totals.open}</PanelLink>
              ) : null
            }
          >
            <DetailsList
              rows={[
                { label: copy.totals.scans, value: totals.totals.scans },
                { label: copy.totals.billed, value: formatPaise(totals.totals.billedPaise) },
                { label: copy.totals.net, value: formatPaise(totals.totals.netPaise) },
                { label: copy.totals.reported, value: totals.totals.reported },
              ]}
            />
          </Panel>
        ) : null}
        {lowStock ? (
          <Panel
            title={copy.stock.title}
            action={
              may(P.stockAdjust) ? (
                <PanelLink href="/app/settings/radiology-consumables">{copy.stock.open}</PanelLink>
              ) : null
            }
          >
            {lowStock.items.length === 0 ? (
              <p className="type-label text-muted-foreground">{copy.stock.none}</p>
            ) : (
              <ul className="rad-versions">
                {lowStock.items.map((item) => (
                  <li key={item.id}>
                    <span className="type-label-strong">
                      {item.name} <Badge variant="warning">{kinds[item.kind] ?? item.kind}</Badge>
                    </span>
                    <span className="type-small text-muted-foreground">
                      {fill(copy.stock.line, {
                        onHand: item.onHand,
                        unit: item.unit,
                        level: item.lowStockLevel,
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ) : null}
        {catalogue ? (
          <Panel
            title={copy.catalogue.title}
            hint={copy.catalogue.hint}
            action={
              may(P.catalogueRead) ? (
                <PanelLink href="/app/settings/radiology-scans">{copy.catalogue.open}</PanelLink>
              ) : null
            }
          >
            <DetailsList
              rows={[
                { label: copy.catalogue.scans, value: catalogue.activeScans },
                { label: copy.catalogue.kinds, value: catalogue.modalitiesOn },
              ]}
            />
          </Panel>
        ) : null}
      </div>
    </div>
  );
}
