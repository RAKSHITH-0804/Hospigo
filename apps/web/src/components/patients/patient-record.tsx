import { ArrowLeft } from 'lucide-react';
import { ReportReviewButton } from '@/components/opd/report-review';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { PatientClinicalHistory } from '@/components/patients/patient-clinical-history';
import { PatientOverview } from '@/components/patients/patient-overview';
import { PrintMenu } from '@/components/print/print-menu';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { PersonHeader, type PersonFact } from '@/components/ui/person-header';
import { TokenChip } from '@/components/ui/token-chip';
import { Workspace } from '@/components/ui/workspace';
import { CLINICAL_STATUS_VARIANT } from '@/components/opd/visit-header';
import { tokenText } from '@/lib/opd/token-label';
import { staffCopy } from '@/config/staff-copy';
import { factLine, whole } from '@/components/ui/facts';
import { ageDisplay, EMPTY_VALUE, formatPhoneDisplay, genderLabel } from '@/lib/patients/format';
import type { FormConfigField, PatientDetail } from '@/lib/patients/types';
import { cn } from '@/lib/utils';
import { BillsPanel, VisitsPanel } from '@/components/opd/visit-lists';
import { PatientReportsPanel } from '@/components/radiology/patient-reports-panel';
import type { PatientReportsTabData } from '@/lib/radiology/types';
import { newVisitPath } from '@/lib/opd/client';
import type { BillsTabData, PatientOverviewState, VisitsTabData } from '@/lib/opd/types';
import {
  RECORD_TAB_BILLS,
  RECORD_TAB_REPORTS,
  RECORD_TAB_VISITS,
  RecordTabs,
  ViewProfileButton,
} from './record-tabs';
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
  const age =
    patient.ageYears === null || patient.ageYears === undefined ? EMPTY_VALUE : ageDisplay(patient);
  const ageGender = [age, genderLabel(patient.gender)].filter((part) => part !== EMPTY_VALUE);
  const line = factLine(
    [patient.uhid, ageGender.join(' / ')].filter((part) => part !== '').map(whole),
  );
  const phone = formatPhoneDisplay(patient.phone);

  // The facts of the last visit, only when the caller may see visits and there is one.
  const latest = overview.status === 'ok' ? (overview.data.visits?.items[0] ?? null) : null;
  const facts: PersonFact[] = [];
  if (latest) {
    if (latest.token) {
      facts.push({
        label: copy.record.tokenNo,
        value: <TokenChip>{tokenText(latest.token.label, latest.status)}</TokenChip>,
      });
    }
    facts.push({ label: copy.record.overview.doctor, value: latest.doctor.name });
    if (latest.doctor.department) {
      facts.push({ label: copy.record.department, value: latest.doctor.department });
    }
    facts.push({
      label: copy.record.overview.status,
      value: (
        <Badge variant={CLINICAL_STATUS_VARIANT[latest.status]}>
          {staffCopy.opd.clinical.visitStatus[latest.status]}
        </Badge>
      ),
    });
  }

  const hrefFor = (tab: string, pageParam: string) => (page: number) =>
    `${base}?tab=${tab}&${pageParam}=${page}`;

  const actions = (
    <Panel title={copy.record.actionsTitle} className="record-actions">
      <div className="record-actions-list">
        {canCreateVisit ? (
          <Link href={newVisitPath(patient.id)} className={cn(buttonVariants(), 'touch-target')}>
            {staffCopy.opd.newVisit.action}
          </Link>
        ) : null}
        {canRaiseReportReview ? <ReportReviewButton presetQuery={patient.uhid} /> : null}
        {canWrite ? (
          <Link
            href={`${base}/edit`}
            className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
          >
            {copy.record.editPatient}
          </Link>
        ) : null}
        <PrintMenu patientId={patient.id} name={patient.name} variant="button" />
      </div>
    </Panel>
  );

  return (
    <div className="record-page flex flex-col gap-[var(--space-3)]">
      <PageHeader
        title={copy.record.pageTitle}
        description={copy.record.pageLead}
        actions={
          <Link
            href="/app/patients"
            className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
          >
            <ArrowLeft aria-hidden="true" />
            {copy.record.registry}
          </Link>
        }
      />
      <RecordTabs
        header={
          <PersonHeader
            id={patient.id}
            name={patient.name}
            nameAs="h2"
            line={line}
            phone={phone === EMPTY_VALUE ? undefined : phone}
            facts={facts}
            actions={<ViewProfileButton />}
            avatarLabel={copy.record.overview.avatarAria.replace('{name}', patient.name)}
            testId="patient-header"
          />
        }
        overview={
          <Workspace layout="details">
            <PatientOverview patient={patient} formFields={formFields} overview={overview} />
            {actions}
          </Workspace>
        }
        initialTab={initialTab}
        visits={
          <Panel title={copy.record.tabVisits} table className="record-panel">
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
          </Panel>
        }
        bills={
          <Panel title={copy.record.tabBills} table className="record-panel">
            <BillsPanel
              tab={billsTab}
              hrefFor={hrefFor(RECORD_TAB_BILLS, opdWebConfig.billsPageParam)}
              canReadBills={canReadBills}
              canRequestRefund={canRequestRefund}
            />
          </Panel>
        }
        reports={
          reportsTab ? (
            <Panel title={copy.record.tabReports} table className="record-panel">
              <PatientReportsPanel
                tab={reportsTab}
                hrefFor={hrefFor(RECORD_TAB_REPORTS, opdWebConfig.reportsPageParam)}
              />
            </Panel>
          ) : undefined
        }
      />
      {canViewHistory ? <PatientClinicalHistory patientId={patient.id} /> : null}
    </div>
  );
}
