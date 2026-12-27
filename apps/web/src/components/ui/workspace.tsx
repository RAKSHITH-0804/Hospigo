import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The column layouts of the working screens (one column when the page is narrow):
 *   queue       2.8 / 1     a list and its side panel
 *   main-side   2.1 / 1     a form and a lookup, a board and what waits
 *   details     2 / 1       a record and its actions
 *   admission   2.2 / 1     numbered panels and a summary
 *   consult     .78 / 1.85 / 1.45   visit, notes, orders (two columns, visit full width, when narrower)
 *   counter     .9 / 1.7 / 1        search, bill, customer (customer full width when narrower)
 * Each direct child is one column.
 */
export type WorkspaceLayout =
  'queue' | 'main-side' | 'details' | 'admission' | 'consult' | 'counter';

export function Workspace({
  layout,
  children,
  className,
}: {
  layout: WorkspaceLayout;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="ui-workspace-wrap">
      <div className={cn('ui-workspace', className)} data-layout={layout}>
        {children}
      </div>
    </div>
  );
}

/** Label at the left, value at the right, a line between rows (a record's details). */
export function DetailsList({ rows }: { rows: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="ui-details">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
