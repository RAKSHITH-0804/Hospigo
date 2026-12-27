import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { cn } from '@/lib/utils';

/**
 * A titled panel of a page: heading at the left, one action at the right (a text link or a select),
 * then the body. Panels side by side keep their own heights.
 */
export function Panel({
  title,
  hint,
  action,
  children,
  table,
  className,
  testId,
  label,
}: {
  title?: string;
  /** A short explanation: a hover tip on the heading, and read by screen readers. */
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
  /** A panel that holds a table: a little less padding. */
  table?: boolean;
  className?: string;
  testId?: string;
  /** The name of a panel without a visible heading. */
  label?: string;
}) {
  const titleId = useId();
  return (
    <section
      className={cn('ui-panel', table && 'ui-panel-table', className)}
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : label}
      data-testid={testId}
    >
      {title || action ? (
        <div className="ui-panel-head" title={hint}>
          {title ? (
            <CardHeading id={titleId} className="ui-panel-title">
              {title}
            </CardHeading>
          ) : (
            <span />
          )}
          {action}
        </div>
      ) : null}
      {hint ? <p className="sr-only">{hint}</p> : null}
      {children}
    </section>
  );
}

/** The text link at the right of a panel heading ("View queue"). */
export function PanelLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="ui-panel-link touch-target">
      {children}
    </Link>
  );
}
