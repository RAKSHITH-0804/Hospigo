import { Alert } from '@/components/ui/alert';
import type { Metadata } from 'next';
import { PatientRecord } from '@/components/patients/patient-record';
import { EmptyState } from '@/components/states/empty-state';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { opdWebConfig } from '@/config/opd';
import { opdErrorMessageFor } from '@/lib/opd/client';
import {
  apiPatientBillsPath,
  apiPatientOverviewPath,
  apiPatientVisitsPath,
} from '@/lib/opd/server';
import type {
  BillsTabData,
  PatientBillListResponse,
  PatientOverviewData,
  PatientOverviewState,
  VisitListResponse,
  VisitsTabData,
} from '@/lib/opd/types';
import { errorMessageFor } from '@/lib/patients/client';
import {
  API_PATIENT_FORM_CONFIG,
  API_PATIENTS,
  fetchStaffOnServer,
  serverErrorCode,
} from '@/lib/patients/server';
import type { FormConfigResponse, PatientDetail } from '@/lib/patients/types';
import {
  apiRadiologyPatientReports,
  type PatientReportsResponse,
  type PatientReportsTabData,
} from '@/lib/radiology/types';

export const metadata: Metadata = { title: staffCopy.pageTitles.patientRecord };

export default async function PatientRecordPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission('patients.registry.read');
  const { id } = await params;
  const canWrite = session.permissions?.includes('patients.registry.write') ?? false;
  const permissions = session.permissions ?? [];
  const canReadVisits = permissions.includes('opd.visits.read');
  const canReadBills = permissions.includes('opd.billing.read');
  // the Reports tab needs Radiology on for the branch, the right to read reports and (checked again by the API) the patient record
  const canReadReports =
    permissions.includes('radiology.report.read') &&
    (session.enabledModules ?? []).some((m) => m.code === 'RADIOLOGY');
  const canSeeConsultation =
    permissions.includes('opd.prints.clinical') ||
    permissions.includes('patients.history.view_all');
  const canCreateVisit =
    permissions.includes('opd.visits.create') && permissions.includes('opd.billing.collect');
  const query = (await searchParams) ?? {};
  const rawPage = Number(
    Array.isArray(query[opdWebConfig.visitsPageParam])
      ? undefined
      : query[opdWebConfig.visitsPageParam],
  );
  const visitsPage = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const rawBillsPage = Number(
    Array.isArray(query[opdWebConfig.billsPageParam])
      ? undefined
      : query[opdWebConfig.billsPageParam],
  );
  const billsPage = Number.isInteger(rawBillsPage) && rawBillsPage >= 1 ? rawBillsPage : 1;
  const rawReportsPage = Number(
    Array.isArray(query[opdWebConfig.reportsPageParam])
      ? undefined
      : query[opdWebConfig.reportsPageParam],
  );
  const reportsPage = Number.isInteger(rawReportsPage) && rawReportsPage >= 1 ? rawReportsPage : 1;
  const initialTab = typeof query.tab === 'string' ? query.tab : undefined;

  // Independent fetches run in parallel (one wait, not sequential).
  const [detail, config, visits, bills, summary, reports] = await Promise.all([
    fetchStaffOnServer<PatientDetail>(`${API_PATIENTS}/${encodeURIComponent(id)}`),
    fetchStaffOnServer<FormConfigResponse>(API_PATIENT_FORM_CONFIG),
    canReadVisits
      ? fetchStaffOnServer<VisitListResponse>(apiPatientVisitsPath(id), {
          page: visitsPage,
          pageSize: opdWebConfig.visitsPageSize,
        })
      : Promise.resolve(null),
    canReadBills
      ? fetchStaffOnServer<PatientBillListResponse>(apiPatientBillsPath(id), {
          page: billsPage,
          pageSize: opdWebConfig.visitsPageSize,
        })
      : Promise.resolve(null),
    // ONE summary call (last 3 visits and bills, follow-up window, same phone): the API leaves out what this
    // caller may not see
    fetchStaffOnServer<PatientOverviewData>(apiPatientOverviewPath(id)),
    canReadReports
      ? fetchStaffOnServer<PatientReportsResponse>(apiRadiologyPatientReports(id), {
          page: reportsPage,
          pageSize: opdWebConfig.visitsPageSize,
        })
      : Promise.resolve(null),
  ]);

  let visitsTab: VisitsTabData = { status: 'noAccess' };
  if (visits) {
    visitsTab =
      visits.status === 'ok'
        ? { status: 'ok', data: visits.data }
        : visits.status === 'forbidden'
          ? { status: 'noAccess' }
          : { status: 'error', message: opdErrorMessageFor(serverErrorCode(visits)) };
  }

  let billsTab: BillsTabData = { status: 'noAccess' };
  if (bills) {
    billsTab =
      bills.status === 'ok'
        ? { status: 'ok', data: bills.data }
        : bills.status === 'forbidden'
          ? { status: 'noAccess' }
          : { status: 'error', message: opdErrorMessageFor(serverErrorCode(bills)) };
  }

  let reportsTab: PatientReportsTabData | null = null;
  if (reports) {
    reportsTab =
      reports.status === 'ok'
        ? { status: 'ok', data: reports.data }
        : reports.status === 'forbidden' || reports.status === 'notFound'
          ? { status: 'noAccess' }
          : { status: 'error', message: opdErrorMessageFor(serverErrorCode(reports)) };
  }

  if (detail.status === 'notFound') {
    return (
      <EmptyState
        title={staffCopy.patients.record.notFoundTitle}
        description={staffCopy.patients.record.notFoundDescription}
      />
    );
  }
  if (detail.status !== 'ok') {
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(detail))}</Alert>;
  }

  const formFields = config.status === 'ok' ? (config.data.fields ?? []) : [];
  const overview: PatientOverviewState =
    summary.status === 'ok'
      ? { status: 'ok', data: summary.data }
      : summary.status === 'forbidden'
        ? { status: 'none' }
        : { status: 'error', message: opdErrorMessageFor(serverErrorCode(summary)) };

  return (
    <PatientRecord
      patient={detail.data}
      formFields={formFields}
      overview={overview}
      canWrite={canWrite}
      canCreateVisit={canCreateVisit}
      canReadBills={canReadBills}
      canRequestRefund={permissions.includes('opd.refunds.request')}
      canEditSymptoms={permissions.includes('opd.visits.create')}
      canSeeTests={permissions.includes('opd.investigations.bill')}
      canViewHistory={permissions.includes('patients.history.view_all')}
      canSeeConsultation={canSeeConsultation}
      canRaiseReportReview={
        permissions.includes('opd.reportreview.create') &&
        (session.enabledModules ?? []).some((m) => m.code === 'RADIOLOGY')
      }
      visitsTab={visitsTab}
      billsTab={billsTab}
      reportsTab={reportsTab}
      initialTab={initialTab}
    />
  );
}
