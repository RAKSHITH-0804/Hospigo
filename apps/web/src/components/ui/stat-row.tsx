import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The row of number cards above a page: equal columns (as many as there are cards, up to seven, when
 * the page is wide enough), two columns on a phone with an odd last card spanning both.
 */
export function StatRow({
  children,
  layout = 'row',
  className,
  label,
}: {
  children: ReactNode;
  /** `stacked` on the dashboard; `row` (icon beside the number) on list pages. */
  layout?: 'row' | 'stacked';
  className?: string;
  /** Names the group for screen readers (optional). */
  label?: string;
}) {
  return (
    <div
      className="kit-stat-wrap"
      role={label ? 'group' : undefined}
      aria-label={label || undefined}
    >
      <div className={cn('kit-stat-row', className)} data-layout={layout}>
        {children}
      </div>
    </div>
  );
}
