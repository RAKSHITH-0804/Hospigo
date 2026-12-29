import type { ReactNode } from 'react';
import { SkeletonBlock, TableSkeleton } from '@/components/states/skeletons';
import { StatRow } from '@/components/ui/stat-row';

/** A titled card of an Inpatient screen: heading, a short hint, and what may be done on the right. */
export function IpdCard({
  title,
  hint,
  actions,
  children,
}: {
  title: string;
  hint?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="form-card" aria-label={title}>
      <div className="form-card-head">
        <div className="min-w-0">
          <h2 className="type-label-strong">{title}</h2>
          {hint ? <p className="type-small text-muted-foreground">{hint}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Label on the left, value on the right; a row with no value is left out. */
export function KeyValues({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="ipd-kv">
      {rows
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(([label, value]) => (
          <div key={label}>
            <dt className="type-small text-muted-foreground">{label}</dt>
            <dd className="type-label-strong">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** A row of number tiles while they load: the same grid, so nothing jumps. */
export function TilesSkeleton({ count }: { count: number }) {
  return (
    <StatRow>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonBlock key={i} className="skeleton-card" />
      ))}
    </StatRow>
  );
}
/** A table beside a narrow column, stacked on a small screen. */
export function SideSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="ipd-with-column">
      <TableSkeleton rows={rows} />
      <TableSkeleton rows={3} />
    </div>
  );
}
