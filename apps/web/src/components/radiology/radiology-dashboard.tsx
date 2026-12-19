import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { EmptyState } from '@/components/states/empty-state';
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
  const linkClass = 'type-label text-primary underline-offset-4 hover:underline';
  // the places to go from here, each one only for a person who may open it
  const links: Array<{ href: string; label: string }> = [];
  if (pendingOrders && may(P.ordersRead) && may(P.billsCollect)) {
    links.push({ href: INVESTIGATIONS_HREF, label: copy.pending.open });
  }
  if (may(P.statusRead)) {
    links.push({ href: `${INVESTIGATIONS_HREF}?tab=status`, label: copy.work.openStatus });
  }
  if (work && may(P.worklistRead)) {
    links.push({ href: `${RADIOLOGY_HOME_HREF}/worklist`, label: copy.work.openWorklist });
  }
  if (work && may(P.reportUpload)) {
    links.push({ href: `${RADIOLOGY_HOME_HREF}/reports`, label: copy.work.openReports });
  }

  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} description={copy.description} />
      {empty ? <EmptyState title={copy.nothing} /> : null}
      {pendingOrders || work ? (
        <div className="section-stack">
          <div className="radiology-tiles" data-testid="radiology-tiles">
            {pendingOrders ? (
              <>
                <StatCard label={copy.pending.scans} value={pendingOrders.scans} />
                <StatCard label={copy.pending.visits} value={pendingOrders.visits} />
              </>
            ) : null}
            {work ? (
              <>
                <StatCard label={copy.work.toScan} value={work.toScan} />
                <StatCard label={copy.work.inProgress} value={work.inProgress} />
                <StatCard label={copy.work.toReport} value={work.toReport} />
                <StatCard label={copy.work.reportedToday} value={work.reportedToday} />
              </>
            ) : null}
          </div>
          <p className="type-small text-muted-foreground">{copy.tilesHint}</p>
        </div>
      ) : null}
      <div className="radiology-dash-columns">
        <div className="radiology-dash-col">
          {totals ? (
            <Card>
              <CardHeader>
                <CardTitle>{copy.totals.title}</CardTitle>
              </CardHeader>
              <CardContent className="section-stack">
                <div className="radiology-pairs">
                  <StatCard label={copy.totals.scans} value={totals.totals.scans} />
                  <StatCard
                    label={copy.totals.billed}
                    value={formatPaise(totals.totals.billedPaise)}
                  />
                  <StatCard label={copy.totals.net} value={formatPaise(totals.totals.netPaise)} />
                  <StatCard label={copy.totals.reported} value={totals.totals.reported} />
                </div>
                {may(P.reportsRead) ? (
                  <Link href={`${RADIOLOGY_HOME_HREF}/totals`} className={linkClass}>
                    {copy.totals.open}
                  </Link>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
          {links.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>{copy.openTitle}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="radiology-dash-links">
                  {links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href} className={linkClass}>
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
        <div className="radiology-dash-col">
          {lowStock ? (
            <Card>
              <CardHeader>
                <CardTitle>{copy.stock.title}</CardTitle>
              </CardHeader>
              <CardContent className="section-stack">
                {lowStock.items.length === 0 ? (
                  <p className="type-label text-muted-foreground">{copy.stock.none}</p>
                ) : (
                  <ul className="section-stack">
                    {lowStock.items.map((item) => (
                      <li key={item.id} className="flex flex-col">
                        <span className="type-label-strong">
                          {item.name}{' '}
                          <Badge variant="warning">{kinds[item.kind] ?? item.kind}</Badge>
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
                {may(P.stockAdjust) ? (
                  <Link href="/app/settings/radiology-consumables" className={linkClass}>
                    {copy.stock.open}
                  </Link>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
          {catalogue ? (
            <Card>
              <CardHeader>
                <CardTitle>{copy.catalogue.title}</CardTitle>
              </CardHeader>
              <CardContent className="section-stack">
                <div className="radiology-pairs">
                  <StatCard label={copy.catalogue.scans} value={catalogue.activeScans} />
                  <StatCard label={copy.catalogue.kinds} value={catalogue.modalitiesOn} />
                </div>
                <p className="type-small text-muted-foreground">{copy.catalogue.hint}</p>
                {may(P.catalogueRead) ? (
                  <Link href="/app/settings/radiology-scans" className={linkClass}>
                    {copy.catalogue.open}
                  </Link>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
