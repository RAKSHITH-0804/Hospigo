import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { EmptyState } from '@/components/states/empty-state';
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
  const { pendingOrders, lowStock, catalogue } = data;
  const empty = !pendingOrders && !lowStock && !catalogue;

  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} description={copy.description} />
      {empty ? <EmptyState title={copy.nothing} /> : null}
      <div className="settings-columns">
        {pendingOrders ? (
          <Card>
            <CardHeader>
              <CardTitle>{copy.pending.title}</CardTitle>
            </CardHeader>
            <CardContent className="section-stack">
              <div className="stat-grid">
                <StatCard label={copy.pending.scans} value={pendingOrders.scans} />
                <StatCard label={copy.pending.visits} value={pendingOrders.visits} />
              </div>
              <p className="type-small text-muted-foreground">{copy.pending.hint}</p>
              {may(P.ordersRead) ? (
                <Link
                  href={`${RADIOLOGY_HOME_HREF}/orders`}
                  className="type-label text-primary underline-offset-4 hover:underline"
                >
                  {copy.pending.open}
                </Link>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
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
              {may(P.stockRead) ? (
                <Link
                  href="/app/settings/radiology-consumables"
                  className="type-label text-primary underline-offset-4 hover:underline"
                >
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
              <div className="stat-grid">
                <StatCard label={copy.catalogue.scans} value={catalogue.activeScans} />
                <StatCard label={copy.catalogue.kinds} value={catalogue.modalitiesOn} />
              </div>
              <p className="type-small text-muted-foreground">{copy.catalogue.hint}</p>
              {may(P.catalogueRead) ? (
                <Link
                  href="/app/settings/radiology-scans"
                  className="type-label text-primary underline-offset-4 hover:underline"
                >
                  {copy.catalogue.open}
                </Link>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
