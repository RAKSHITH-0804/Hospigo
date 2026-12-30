import { Alert } from '@/components/ui/alert';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ConsultScreen } from '@/components/opd/consult-screen';
import { PreviousVisits } from '@/components/opd/previous-visits';
import { ReportReviewContext } from '@/components/opd/report-review-context';
import { EmptyState } from '@/components/states/empty-state';
import { SkeletonBlock } from '@/components/states/skeletons';
import { Panel } from '@/components/ui/panel';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import type { ConsultationResponse, VitalsResponse } from '@/lib/opd/clinical-types';
import type { VisitTestsResponse } from '@/lib/opd/tests-types';
import { apiConsultationPath, apiVisitTestsPath, apiVisitVitalsPath } from '@/lib/opd/server';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { RADIOLOGY_PERMISSION } from '@/config/radiology-permissions';
import { VisitScansSection } from '@/components/radiology/visit-scans-section';

const copy = staffCopy.opd.clinical;
const QUEUE_PATH = '/app/opd';

export const metadata: Metadata = { title: staffCopy.pageTitles.opdConsult };

export default async function ConsultPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission('opd.notes.read');
  const { id } = await params;
  const permissions = session.permissions ?? [];

  // The note (this read is audited by the API) and the vitals are fetched in parallel.
  const canOrderTests = permissions.includes('opd.investigations.order');
  // read-only stock hint in the prescription box: only when Pharmacy is on and the doctor holds the tick
  const canCheckStock =
    permissions.includes(PHARMACY_PERMISSION.stockCheck) &&
    (session.enabledModules ?? []).some((m) => m.code === 'PHARMACY');
  // the report of this patient's scan (only their own visits; the API checks it again): Radiology on + the reading code
  const canReadScanReports =
    permissions.includes(RADIOLOGY_PERMISSION.reportRead) &&
    (session.enabledModules ?? []).some((m) => m.code === 'RADIOLOGY');
  const [consult, vitals, tests] = await Promise.all([
    fetchStaffOnServer<ConsultationResponse>(apiConsultationPath(id)),
    permissions.includes('opd.vitals.read')
      ? fetchStaffOnServer<VitalsResponse>(apiVisitVitalsPath(id))
      : Promise.resolve(null),
    canOrderTests
      ? fetchStaffOnServer<VisitTestsResponse>(apiVisitTestsPath(id), { withCategory: 'true' })
      : Promise.resolve(null),
  ]);

  if (consult.status === 'notFound') {
    return (
      <EmptyState title={copy.vitals.notFoundTitle} description={copy.vitals.notFoundDescription} />
    );
  }
  if (consult.status !== 'ok') {
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(consult))}</Alert>;
  }

  return (
    <ConsultScreen
      initial={consult.data}
      vitals={vitals && vitals.status === 'ok' ? vitals.data.fields : []}
      canWrite={permissions.includes('opd.notes.write')}
      canRecordVitals={permissions.includes('opd.vitals.write')}
      canAmend={permissions.includes('opd.notes.amend')}
      canOrderTests={canOrderTests}
      canCheckStock={canCheckStock}
      initialTests={tests && tests.status === 'ok' ? tests.data.orders : []}
      settings={{
        autosaveSeconds: opdWebConfig.autosaveSeconds,
        minChars: opdWebConfig.medicineSearchMinChars,
        debounceMs: opdWebConfig.medicineSearchDebounceMs,
        limit: opdWebConfig.medicineSearchLimit,
        calendarWeekStart: opdWebConfig.calendarWeekStart,
        followUpQuickDays: opdWebConfig.followUpQuickDays,
        testsSearch: {
          minChars: opdWebConfig.testsSearchMinChars,
          debounceMs: opdWebConfig.testsSearchDebounceMs,
          limit: opdWebConfig.testsSearchLimit,
        },
      }}
      backHref={QUEUE_PATH}
      canReadVitals={!!vitals && vitals.status === 'ok'}
      canViewPatient={permissions.includes('patients.registry.read')}
      context={
        consult.data.visit.visitType === 'REPORT_REVIEW' && consult.data.visit.previousVisitId ? (
          <Suspense fallback={<SkeletonBlock className="skeleton-row" />}>
            <ReportReviewContext
              patientId={consult.data.visit.patient.id}
              previousVisitId={consult.data.visit.previousVisitId}
              canReadScanReports={canReadScanReports}
              canSeeConsultation={
                permissions.includes('opd.prints.clinical') ||
                permissions.includes('patients.history.view_all')
              }
            />
          </Suspense>
        ) : undefined
      }
      scans={
        canReadScanReports ? (
          <Suspense fallback={<SkeletonBlock className="skeleton-row" />}>
            <VisitScansSection
              visitId={id}
              empty={
                <div className="consult-scans-empty">
                  <Panel title={copy.consult.scansTitle} className="consult-panel">
                    <EmptyState compact title={copy.consult.scansEmpty} />
                  </Panel>
                </div>
              }
            />
          </Suspense>
        ) : undefined
      }
    >
      {/* Streams in after the screen: it never slows the first paint. */}
      <Suspense fallback={<SkeletonBlock className="skeleton-row" />}>
        <PreviousVisits
          patientId={consult.data.visit.patient.id}
          currentVisitId={consult.data.visit.id}
        />
      </Suspense>
    </ConsultScreen>
  );
}
