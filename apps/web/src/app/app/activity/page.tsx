import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActivityLogView } from '@/components/activity/activity-log-view';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import type { ActivityFiltersPayload, ActivityPage } from '@/lib/activity/types';
import { fetchStaffOnServer } from '@/lib/patients/server';

const copy = staffCopy.activity;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * The hospital's activity log (Super Admin: the whole hospital; Admin: the branches in scope). The first page
 * and the filter lists are fetched together on the server, so the screen paints with its lines.
 */
export default async function ActivityPageRoute() {
  const session = await requireKind('HOSPITAL');
  if (!session.permissions?.includes('audit.read')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const [page, filters] = await Promise.all([
    fetchStaffOnServer<ActivityPage>('/activity'),
    fetchStaffOnServer<ActivityFiltersPayload>('/activity/filters'),
  ]);
  if (page.status !== 'ok' || filters.status !== 'ok') {
    return (
      <div className="section-stack content-container-inner">
        <PageHeader title={copy.title} description={copy.hospitalDescription} />
        <Alert tone="danger">{copy.loadError}</Alert>
      </div>
    );
  }
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} description={copy.hospitalDescription} />
      <ActivityLogView
        variant="hospital"
        endpoint="/api/staff/activity"
        initialPage={page.data}
        filtersData={filters.data}
        detail={`${copy.hospitalDetail} ${
          filters.data.scope === 'BRANCHES' ? copy.scopeBranches : copy.scopeHospital
        }`}
      />
    </div>
  );
}
