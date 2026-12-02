import Link from 'next/link';
import { EmptyState } from '@/components/states/empty-state';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import type { HqCounts, HqHealth, IndigoOverview } from '@/lib/indigo/types';
import { cn } from '@/lib/utils';

const copy = staffCopy.admin.hq;
const consoleCopy = staffCopy.admin.console;

/**
 * The HQ home (Phase 2.2): a few real numbers (hospitals, HQ Staff accounts, system health) and the
 * table of hospitals with counts. HQ never enters a hospital: the only link goes to the HQ page of
 * that hospital. A number the person may not see is simply not shown.
 */
export function HqHome({
  overview,
  counts,
  health,
  staffCount,
}: {
  overview: IndigoOverview;
  counts: HqCounts[] | null;
  health: HqHealth | null;
  staffCount: number | null;
}) {
  const byHospital = new Map((counts ?? []).map((c) => [c.hospitalId, c]));
  type Row = IndigoOverview['items'][number];
  const columns: DataTableColumn<Row>[] = [
    {
      id: 'name',
      header: copy.colName,
      cell: (h) => <span className="font-semibold">{h.name}</span>,
    },
    { id: 'code', header: copy.colCode, cell: (h) => h.code, hideOnPhone: true },
    {
      id: 'modules',
      header: copy.colModules,
      cell: (h) => h.modules.join(', '),
      hideOnPhone: true,
    },
    {
      id: 'status',
      header: copy.colStatus,
      cell: (h) => <StatusBadge kind="hospital" value={h.status} />,
    },
    ...(counts
      ? [
          {
            id: 'visits',
            header: copy.colVisitsToday,
            cell: (h: Row) => byHospital.get(h.id)?.visitsToday ?? '-',
          },
          {
            id: 'last',
            header: copy.colLastActivity,
            cell: (h: Row) => {
              const last = byHospital.get(h.id)?.lastActivity;
              return last ? formatDateTime(last) : copy.noActivity;
            },
            hideOnPhone: true,
          },
        ]
      : []),
    {
      id: 'open',
      header: '',
      cell: (h) => (
        <Link href={`/admin/hospitals/${h.id}`} className="underline">
          {copy.open}
        </Link>
      ),
    },
  ];
  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={copy.homeTitle}
        description={copy.countsHint}
        actions={
          overview.canManage ? (
            <Link
              href="/admin/onboard"
              className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
            >
              {consoleCopy.navOnboard}
            </Link>
          ) : null
        }
      />
      <div className="kit-card-grid">
        <StatCard label={copy.kpiHospitals} value={overview.items.length} />
        {staffCount !== null ? <StatCard label={copy.kpiStaff} value={staffCount} /> : null}
        {health ? (
          <StatCard
            label={copy.kpiHealth}
            value={
              <StatusBadge
                kind="hospital"
                value={health.status === 'ok' ? 'ACTIVE' : 'SUSPENDED'}
                label={health.status === 'ok' ? copy.healthOk : copy.healthDegraded}
              />
            }
            hint={fill(copy.healthLine, {
              api: health.api,
              database: health.database,
              storage: health.storage,
              migrations: health.migrations,
            })}
          />
        ) : null}
      </div>
      {overview.items.length === 0 ? (
        <EmptyState
          title={staffCopy.admin.indigo.emptyTitle}
          description={staffCopy.admin.indigo.emptyHint}
        />
      ) : (
        <DataTable<Row>
          caption={staffCopy.hqUi.home.hospitalsHeading}
          rows={overview.items}
          columns={columns}
        />
      )}
    </div>
  );
}
