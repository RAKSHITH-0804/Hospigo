import Link from 'next/link';
import { CardHeading } from '@/components/settings/page-title';
import { EmptyState } from '@/components/states/empty-state';
import { buttonVariants } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { opdWebConfig } from '@/config/opd';
import { consultPath } from '@/lib/opd/clinical-client';
import { fill } from '@/lib/opd/clinical-format';
import { apiPatientVisitsPath } from '@/lib/opd/server';
import type { VisitListResponse } from '@/lib/opd/types';
import { fetchStaffOnServer } from '@/lib/patients/server';
import { formatDateOnly } from '@/lib/patients/format';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.clinical.consult;

/**
 * Earlier COMPLETED visits of this patient that the caller may see (a doctor: their own; a nurse:
 * the branch). Streamed in after the main screen so it never slows the first paint. Opening one
 * shows its read-only note (that read is audited by the API). A failure just shows an empty list.
 */
export async function PreviousVisits({
  patientId,
  currentVisitId,
}: {
  patientId: string;
  currentVisitId: string;
}) {
  const limit = opdWebConfig.previousVisitsLimit;
  const result = await fetchStaffOnServer<VisitListResponse>(apiPatientVisitsPath(patientId), {
    pageSize: limit + 5,
  });
  const visits =
    result.status === 'ok'
      ? result.data.items
          // a scan raised at the reception is not an earlier consultation
          .filter(
            (v) =>
              v.status === 'COMPLETED' && v.id !== currentVisitId && v.visitType !== 'SCAN_ORDER',
          )
          .slice(0, limit)
      : [];
  return (
    <section className="ui-panel consult-panel consult-previous" aria-label={copy.previousHeading}>
      <div className="ui-panel-head">
        <CardHeading className="ui-panel-title">{copy.previousHeading}</CardHeading>
      </div>
      {visits.length === 0 ? (
        <EmptyState compact title={copy.previousEmpty} />
      ) : (
        <ul className="consult-previous-list">
          {visits.map((v) => (
            <li key={v.id} className="consult-previous-item">
              <span className="type-label">
                {fill(copy.previousLine, {
                  date: formatDateOnly(v.visitDate),
                  doctor: v.doctor?.name ?? '',
                })}
              </span>
              <Link
                href={consultPath(v.id)}
                className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
              >
                {copy.previousOpen}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
