import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { RadiologyDashboard } from '@/components/radiology/radiology-dashboard';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { API_RADIOLOGY_HOME, type RadiologyHome } from '@/lib/radiology/types';

/** Radiology dashboard: ONE API call; each block arrives only if the person may see it. */
export default async function RadiologyHomePage() {
  const session = await requireKind('HOSPITAL');
  const home = await fetchStaffOnServer<RadiologyHome>(API_RADIOLOGY_HOME);
  if (home.status !== 'ok') {
    return (
      <div className="section-stack content-container-inner">
        <PageHeader
          title={staffCopy.radiology.home.title}
          description={staffCopy.radiology.home.description}
        />
        <p className="type-label-strong">{staffCopy.radiology.home.loadErrorTitle}</p>
        <Alert tone="danger">{errorMessageFor(serverErrorCode(home))}</Alert>
      </div>
    );
  }
  return <RadiologyDashboard data={home.data} permissions={session.permissions ?? []} />;
}
