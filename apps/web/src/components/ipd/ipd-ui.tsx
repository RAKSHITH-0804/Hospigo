import type { ReactNode } from 'react';
import { SkeletonBlock, TableSkeleton } from '@/components/states/skeletons';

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
export function KeyValues({
  rows,
  paired = false,
}: {
  rows: [label: string, value: ReactNode][];
  /** A record to read: each label bold, its value right beside it, not at the far edge. */
  paired?: boolean;
}) {
  return (
    <dl className={paired ? 'ipd-kv ipd-kv-paired' : 'ipd-kv'}>
      {rows
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(([label, value]) => (
          <div key={label}>
            <dt className={paired ? 'type-label-strong' : 'type-small text-muted-foreground'}>
              {label}
            </dt>
            <dd className={paired ? 'type-label' : 'type-label-strong'}>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** A row of number tiles while they load: the same grid, so nothing jumps. */
export function TilesSkeleton({ count }: { count: number }) {
  return (
    <div className="stat-grid">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonBlock key={i} className="skeleton-card" />
      ))}
    </div>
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
