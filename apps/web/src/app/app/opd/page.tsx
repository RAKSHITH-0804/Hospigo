import { Alert } from '@/components/ui/alert';
import { OpdQueue } from '@/components/opd/opd-queue';
import { OwnInpatientReports } from '@/components/radiology/report-notices';
import { EmptyState } from '@/components/states/empty-state';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { AllBranchesToggle } from '@/components/shell/all-branches-toggle';
import { API_OPD_QUEUE } from '@/lib/opd/server';
import type { QueueResponse } from '@/lib/opd/clinical-types';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

const copy = staffCopy.opd.clinical.queue;

/**
 * The OPD queue. A doctor sees their own waiting patients, a nurse the whole branch. Staff without
 * the queue permission (reception) are pointed to Patients. Real data only: no sample numbers.
 */
export default async function OpdPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const session = await requireKind('HOSPITAL');
  const all = (await searchParams)?.branch === 'ALL' && session.canSwitchBranch === true;
  const permissions = session.permissions ?? [];
  const noAccess = (
    <div className="section-stack content-container-inner">
      <EmptyState title={copy.noAccessTitle} description={copy.noAccessDescription} />
    </div>
  );
  if (!permissions.includes('opd.queue.read')) {
    return noAccess;
  }
  const queue = await (all
    ? fetchStaffOnServer<QueueResponse>(API_OPD_QUEUE, { branch: 'ALL' })
    : fetchStaffOnServer<QueueResponse>(API_OPD_QUEUE));
  if (queue.status === 'forbidden') {
    return noAccess;
  }
  if (queue.status !== 'ok') {
    return (
      <div className="section-stack content-container-inner">
        <p className="type-label-strong">{copy.loadErrorTitle}</p>
        <Alert tone="danger">{errorMessageFor(serverErrorCode(queue))}</Alert>
      </div>
    );
  }
  return (
    <OpdQueue
      allBranches={all}
      initial={queue.data}
      refreshSeconds={opdWebConfig.queueRefreshSeconds}
      canOpenConsultation={permissions.includes('opd.notes.write')}
      canViewNotes={permissions.includes('opd.notes.read')}
      canPrintClinical={permissions.includes('opd.prints.clinical')}
      canRecordVitals={permissions.includes('opd.vitals.write')}
      canRequestCancel={permissions.includes('opd.refunds.request')}
      canEditSymptoms={permissions.includes('opd.visits.create')}
      canCreateVisit={
        permissions.includes('opd.visits.create') &&
        permissions.includes('opd.billing.collect') &&
        permissions.includes('patients.registry.read')
      }
      canRaiseReportReview={
        permissions.includes('opd.reportreview.create') &&
        (session.enabledModules ?? []).some((m) => m.code === 'RADIOLOGY')
      }
      branchToggle={
        session.canSwitchBranch === true ? (
          <AllBranchesToggle href="/app/opd" active={all} inline />
        ) : null
      }
      notices={<OwnInpatientReports />}
    />
  );
}
