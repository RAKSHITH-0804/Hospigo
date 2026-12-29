import { CardHeading } from '@/components/settings/page-title';
import { ConsultationViewButton } from '@/components/opd/consultation-view';
import { VisitScansSection } from '@/components/radiology/visit-scans-section';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { apiPatientVisitsPath } from '@/lib/opd/server';
import type { VisitListResponse } from '@/lib/opd/types';
import { fetchStaffOnServer } from '@/lib/patients/server';
import { formatDateOnly } from '@/lib/patients/format';

const copy = staffCopy.opd.reportReview.consult;

/**
 * On a Report review visit: the earlier consultation (a read-only summary) and the scan reports of that visit, together, so
 * the doctor sees both while writing the new notes and prescription on this visit. The earlier consultation is never changed.
 * Server part: streams in after the screen (inside Suspense), a failure just leaves the date out.
 */
export async function ReportReviewContext({
  patientId,
  previousVisitId,
  canReadScanReports,
  canSeeConsultation,
}: {
  patientId: string;
  previousVisitId: string;
  canReadScanReports: boolean;
  canSeeConsultation: boolean;
}) {
  const visits = await fetchStaffOnServer<VisitListResponse>(apiPatientVisitsPath(patientId), {
    pageSize: 50,
  });
  const earlier =
    visits.status === 'ok' ? visits.data.items.find((v) => v.id === previousVisitId) : undefined;
  return (
    <section
      className="ui-panel consult-panel consult-review"
      aria-label={copy.heading}
      data-testid="report-review-context"
    >
      <div className="flex flex-col">
        <CardHeading className="ui-panel-title">{copy.heading}</CardHeading>
        <p className="type-small text-muted-foreground">{copy.description}</p>
      </div>
      {canSeeConsultation && earlier ? (
        <div className="flex flex-wrap items-center gap-[var(--space-3)]">
          <span className="type-label">
            {fill(copy.earlier, { date: formatDateOnly(earlier.visitDate) })}
          </span>
          <ConsultationViewButton
            patientId={patientId}
            visitId={earlier.id}
            visitDate={earlier.visitDate}
          />
        </div>
      ) : null}
      {canReadScanReports ? <VisitScansSection visitId={previousVisitId} /> : null}
    </section>
  );
}
