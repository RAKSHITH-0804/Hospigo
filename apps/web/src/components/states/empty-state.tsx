import { Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import { staffCopy } from '@/config/staff-copy';

/**
 * Nothing to show yet: an icon, a title, one line of help, and optionally the next action.
 * `compact` is the small dashed block inside a panel: tinted tile and words on one line.
 */
export function EmptyState({
  title = staffCopy.kit.emptyTitle,
  description,
  action,
  icon,
  compact,
  tone = 'blue',
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
  compact?: boolean;
  /** The tint of the compact tile. */
  tone?: 'blue' | 'green' | 'amber' | 'rose' | 'violet';
}) {
  if (compact) {
    return (
      <div className="ui-empty-compact" data-slot="empty-state">
        <span className={`ui-tone-tile tone-${tone}`} aria-hidden="true">
          {icon ?? <Inbox />}
        </span>
        <p>
          {title}
          {description ? <span> {description}</span> : null}
        </p>
        {action}
      </div>
    );
  }
  return (
    <div className="kit-state" data-slot="empty-state">
      <span className="kit-state-icon" aria-hidden="true">
        {icon ?? <Inbox className="size-5" />}
      </span>
      <div>
        <p className="type-label-strong">{title}</p>
        {description ? <p className="type-label text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
