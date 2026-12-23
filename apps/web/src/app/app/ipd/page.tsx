import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ComingLater } from '@/components/coming-later';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_SETUP_HREF } from '@/lib/ipd/routes';
import { IPD_API, type IpdCounts } from '@/lib/ipd/types';
import { fetchStaffOnServer } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.dashboard.title };

/** The IPD dashboard: simple counts for people who see the bed board; others go to their first page. */
export default async function IpdPage() {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  if (!permissions.includes('ipd.board.read')) {
    if (permissions.includes('ipd.admissions.read')) redirect('/app/ipd/admissions');
    if (permissions.includes('ipd.setup.write')) redirect(IPD_SETUP_HREF);
    return <ComingLater title={staffCopy.pageTitles.ipd} />;
  }
  const copy = staffCopy.ipd.dashboard;
  const result = await fetchStaffOnServer<IpdCounts>(IPD_API.dashboard);
  const counts = result.status === 'ok' ? result.data : null;
  return (
    <div className="section-stack">
      <PageHeader title={copy.title} description={copy.description} />
      {counts ? (
        <div className="stat-grid">
          <StatCard label={copy.inUse} value={counts.bedsInUse} href="/app/ipd/beds" />
          <StatCard label={copy.free} value={counts.free} href="/app/ipd/beds" />
          <StatCard label={copy.cleaning} value={counts.cleaning} href="/app/ipd/beds" />
          <StatCard
            label={copy.today}
            value={counts.admittedToday}
            href={permissions.includes('ipd.admissions.read') ? '/app/ipd/admissions' : undefined}
          />
          <StatCard label={copy.waiting} value={counts.waiting} href="/app/ipd/beds" />
        </div>
      ) : (
        <Alert tone="danger">{copy.loadError}</Alert>
      )}
    </div>
  );
}
