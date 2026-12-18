import type { Metadata } from 'next';
import { ActivityLogView } from '@/components/activity/activity-log-view';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';
import type { ActivityFiltersPayload, ActivityPage } from '@/lib/activity/types';
import { fetchStaffOnServer } from '@/lib/patients/server';

const copy = staffCopy.activity;

export const metadata: Metadata = { title: copy.hqTitle };

/**
 * The HQ activity log: every hospital and HQ itself, newest first, with filters (HQ Admin only). HQ never
 * sees a patient name, a UHID or money here: the API cannot read them for HQ.
 */
export default async function ActivityPage() {
  const [page, filters] = await Promise.all([
    fetchStaffOnServer<ActivityPage>('/indigo/activity'),
    fetchStaffOnServer<ActivityFiltersPayload>('/indigo/activity/filters'),
  ]);
  if (page.status !== 'ok' || filters.status !== 'ok') {
    return (
      <div className="section-stack content-container-inner">
        <PageHeader title={copy.hqTitle} description={copy.hqDescription} />
        <Alert tone="warning">{staffCopy.admin.console.ownerOnly}</Alert>
      </div>
    );
  }
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.hqTitle} description={copy.hqDescription} />
      <ActivityLogView
        variant="hq"
        endpoint="/api/staff/indigo/activity"
        initialPage={page.data}
        filtersData={filters.data}
      />
    </div>
  );
}
