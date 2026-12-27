import { ReportReviewButton } from '@/components/opd/report-review';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { PatientClinicalHistory } from '@/components/patients/patient-clinical-history';
import { PatientOverview } from '@/components/patients/patient-overview';
import { PrintMenu } from '@/components/print/print-menu';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';
import { factLine, whole } from '@/components/ui/facts';
import { ageDisplay, EMPTY_VALUE, formatPhoneDisplay, genderLabel } from '@/lib/patients/format';
import { initialsOf } from '@/lib/patients/overview';
import type { FormConfigField, PatientDetail } from '@/lib/patients/types';
import { cn } from '@/lib/utils';
import { BillsPanel, VisitsPanel } from '@/components/opd/visit-lists';
import { PatientReportsPanel } from '@/components/radiology/patient-reports-panel';
import type { PatientReportsTabData } from '@/lib/radiology/types';
import { newVisitPath } from '@/lib/opd/client';
import type { BillsTabData, PatientOverviewState, VisitsTabData } from '@/lib/opd/types';
import { RECORD_TAB_BILLS, RECORD_TAB_REPORTS, RECORD_TAB_VISITS, RecordTabs } from './record-tabs';
import { opdWebConfig } from '@/config/opd';

const copy = staffCopy.patients;

/**
 * Patient record (server component). The page fetches the data on the server; only the tab switch (RecordTabs) and
 * the Print menu are client components.
 */
export function PatientRecord({
  patient,
  formFields = [],
  overview = { status: 'none' },
  canWrite,
  canCreateVisit = false,
  canReadBills = false,
  canRequestRefund = false,
  canEditSymptoms = false,
  canSeeTests = false,
  canViewHistory = false,
  canSeeConsultation = false,
  canRaiseReportReview = false,
  visitsTab = { status: 'noAccess' },
  billsTab = { status: 'noAccess' },
  reportsTab = null,
  initialTab,
}: {
  patient: PatientDetail;
  /** The hospital's registration form fields (enabled ones): the Overview shows the fields the hospital has. */
  formFields?: readonly FormConfigField[];
  /** The Overview summary (last visits and bills, follow-up window, same phone), already trimmed to the caller. */
  overview?: PatientOverviewState;
  canWrite: boolean;
  /** Both permissions needed to create a visit: opd.visits.create and opd.billing.collect. */
  canCreateVisit?: boolean;
  /** opd.billing.read: bills (and receipts) are shown. */
  canReadBills?: boolean;
  canRequestRefund?: boolean;
  /** Reception may change the symptoms of a waiting visit (opd.visits.create). */
  canEditSymptoms?: boolean;
  canSeeTests?: boolean;
  /** A doctor (or the Indigo Owner) may open the whole history of any patient, read-only (logged). */
  canViewHistory?: boolean;
  /** The Consultation column: the read-only summary of a completed visit (opd.prints.clinical or the history right). */
  canSeeConsultation?: boolean;
  /** Start a Report review for this patient (opd.reportreview.create, with Radiology on). */
  canRaiseReportReview?: boolean;
  /** The patient's visits for the active branch (page already fetched on the server). */
  visitsTab?: VisitsTabData;
  /** All bills of the patient for the active branch (consultation and tests). */
  billsTab?: BillsTabData;
  /** The patient's scans and reports; null hides the tab (Radiology is off, or the caller may not read reports). */
  reportsTab?: PatientReportsTabData | null;
  initialTab?: string;
}) {
  const base = `/app/patients/${encodeURIComponent(patient.id)}`;
  const line = factLine(
    [
      patient.uhid,
      genderLabel(patient.gender),
      patient.ageYears === null || patient.ageYears === undefined
        ? EMPTY_VALUE
        : ageDisplay(patient),
      formatPhoneDisplay(patient.phone),
    ]
      .filter((part) => part && part !== EMPTY_VALUE)
      .map(whole),
  );

  const hrefFor = (tab: string, pageParam: string) => (page: number) =>
    `${base}?tab=${tab}&${pageParam}=${page}`;

  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <PageHeader
        className="patient-band"
        title={patient.name}
        description={line}
        backHref="/app/patients"
        leading={
          <span
            className="patient-avatar"
            role="img"
            aria-label={copy.record.overview.avatarAria.replace('{name}', patient.name)}
          >
            {initialsOf(patient.name)}
          </span>
        }
        actions={
          <>
            {canCreateVisit ? (
              <Link
                href={newVisitPath(patient.id)}
                className={cn(buttonVariants(), 'touch-target')}
              >
                {staffCopy.opd.newVisit.action}
              </Link>
            ) : null}
            {canRaiseReportReview ? <ReportReviewButton presetQuery={patient.uhid} /> : null}
            <PrintMenu patientId={patient.id} name={patient.name} variant="button" />
            {canWrite ? (
              <Link
                href={`${base}/edit`}
                className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
              >
                {copy.record.editAction}
              </Link>
            ) : null}
          </>
        }
      />
      <RecordTabs
        overview={<PatientOverview patient={patient} formFields={formFields} overview={overview} />}
        initialTab={initialTab}
        visits={
          <VisitsPanel
            tab={visitsTab}
            hrefFor={hrefFor(RECORD_TAB_VISITS, opdWebConfig.visitsPageParam)}
            canSeeReceipt={canReadBills}
            canRequestRefund={canRequestRefund && canReadBills}
            canSeeTests={canSeeTests}
            canEditSymptoms={canEditSymptoms}
            canSeeConsultation={canSeeConsultation}
            patientId={patient.id}
          />
        }
        bills={
          <BillsPanel
            tab={billsTab}
            hrefFor={hrefFor(RECORD_TAB_BILLS, opdWebConfig.billsPageParam)}
            canReadBills={canReadBills}
            canRequestRefund={canRequestRefund}
          />
        }
        reports={
          reportsTab ? (
            <PatientReportsPanel
              tab={reportsTab}
              hrefFor={hrefFor(RECORD_TAB_REPORTS, opdWebConfig.reportsPageParam)}
            />
          ) : undefined
        }
      />
      {canViewHistory ? <PatientClinicalHistory patientId={patient.id} /> : null}
    </div>
  );
}
