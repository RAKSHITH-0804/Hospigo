import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * A card for one thing in a list (a branch, a hospital): a small icon, the title, a status slot,
 * the facts, and a row of actions at the bottom.
 */
export function EntityCard({
  icon,
  title,
  status,
  children,
  actions,
  className,
}: {
  icon?: ReactNode;
  title: string;
  status?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <article className={cn('kit-entity', className)} data-slot="entity-card">
      <div className="kit-entity-head">
        {icon ? (
          <span className="kit-entity-icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <h3 className="kit-entity-title">{title}</h3>
        {status}
      </div>
      {children}
      {actions ? <div className="kit-entity-actions">{actions}</div> : null}
    </article>
  );
}
