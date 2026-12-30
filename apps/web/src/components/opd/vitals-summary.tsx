import { HeartPulse } from 'lucide-react';
import Link from 'next/link';
import { CardHeading } from '@/components/settings/page-title';
import { EmptyState } from '@/components/states/empty-state';
import { Badge } from '@/components/ui/badge';
import { staffCopy } from '@/config/staff-copy';
import type { VitalsReadingView } from '@/lib/opd/clinical-types';

const copy = staffCopy.opd.clinical;

/** Read-only current vitals of a visit (consultation screen). Out-of-range values are flagged. */
export function VitalsSummary({
  readings,
  editHref,
  viewHref,
}: {
  readings: VitalsReadingView[];
  /** Present only for staff who may record vitals. */
  editHref?: string;
  /** For staff who may only read them. */
  viewHref?: string;
}) {
  return (
    <section className="consult-vitals-band" aria-label={copy.consult.vitalsHeading}>
      <div className="ui-panel-head">
        <CardHeading className="ui-panel-title">{copy.consult.vitalsHeading}</CardHeading>
        {editHref ? (
          <Link href={editHref} className="ui-panel-link touch-target">
            {copy.consult.vitalsEdit}
          </Link>
        ) : viewHref ? (
          <Link href={viewHref} className="ui-panel-link touch-target">
            {copy.consult.vitalsView}
          </Link>
        ) : null}
      </div>
      {readings.length === 0 ? (
        <EmptyState compact icon={<HeartPulse />} title={copy.consult.vitalsEmpty} />
      ) : (
        <div className="ui-vitals-wrap">
          <ul className="ui-vitals consult-vitals-tiles">
            {readings.map((r) => (
              <li
                key={r.code}
                className="ui-vital consult-vitals-tile"
                data-out-of-range={r.outOfRange}
              >
                <span className="ui-vital-label">{r.name}</span>
                <span className="consult-vitals-value">
                  <strong className="ui-vital-value">{r.value}</strong>{' '}
                  <span className="ui-vital-unit">{r.unit}</span>
                </span>
                {r.outOfRange ? <Badge variant="danger">{copy.vitals.outOfRange}</Badge> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
