import { Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import { staffCopy } from '@/config/staff-copy';

/** Nothing to show yet: an icon, a title, one line of help, and optionally the next action. */
export function EmptyState({
  title = staffCopy.kit.emptyTitle,
  description,
  action,
  icon,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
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
