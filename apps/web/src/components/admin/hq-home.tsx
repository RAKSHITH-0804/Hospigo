import { ArrowRight, Building2 } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/states/empty-state';
import { buttonVariants } from '@/components/ui/button';
import { HqHospitalsTable } from '@/components/admin/hq-hospitals-table';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { staffCopy } from '@/config/staff-copy';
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
  const quickAll: Array<{ href: string; label: string } | null> = [
    overview.canManage ? { href: '/admin/onboard', label: consoleCopy.navOnboard } : null,
    { href: '/admin/library', label: staffCopy.library.navLibrary },
    // HQ Staff and the activity log are for the HQ Admin only: the menu hides them, so the quick actions do too
    overview.canManage ? { href: '/admin/employees', label: consoleCopy.navEmployees } : null,
    overview.canManage ? { href: '/admin/activity', label: copy.navActivity } : null,
  ];
  const quickLinks = quickAll.filter((l) => l !== null);
  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={copy.homeTitle}
        description={copy.countsHint}
        actions={
          overview.canManage && overview.items.length === 0 ? (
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
        <HqHospitalsTable rows={overview.items} counts={counts} canManage={overview.canManage} />
      )}
      <section className="pd-card" aria-labelledby="hq-quick-title" data-testid="hq-quick">
        <h2 id="hq-quick-title" className="type-section-title">
          {staffCopy.dashboard.quickTitle}
        </h2>
        <div className="pd-quick-grid">
          {quickLinks.map((l) => (
            <Link key={l.href} href={l.href} className="pd-quick-link">
              <Building2 aria-hidden="true" className="pd-quick-icon" />
              <span className="type-label-strong">{l.label}</span>
              <ArrowRight aria-hidden="true" className="pd-quick-arrow" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
