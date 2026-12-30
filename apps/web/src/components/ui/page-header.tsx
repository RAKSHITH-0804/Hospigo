import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Breadcrumb, type Crumb } from '@/components/ui/breadcrumb';
import { HistoryBackButton } from '@/components/ui/history-back-button';
import { PageIcon } from '@/components/ui/page-icon';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';
import { WorkspaceEyebrow } from '@/components/ui/workspace-eyebrow';

export function PageHeader({
  title,
  description,
  actions,
  backHref,
  backToPrevious,
  breadcrumbs,
  className,
  leading,
  icon = true,
}: {
  title: string;
  /** Plain words, or a line of facts (see factLine) that wraps only between them. */
  description?: ReactNode;
  actions?: ReactNode;
  /** Optional back control; hidden when printing via `.no-print`. */
  backHref?: string;
  /** Back to the page the person came from (browser history); this address is used when there is none. */
  backToPrevious?: string;
  /** Where the person is (parents as links, then this page). */
  breadcrumbs?: readonly Crumb[];
  className?: string;
  /** Something before the title block (for example the avatar of a person). */
  leading?: ReactNode;
  /** `false`: no section icon (the dashboard greeting). A name: another section's icon than the address says. */
  icon?: boolean | string;
}) {
  return (
    <header className={cn('page-header', className)}>
      {/* a person's picture, or the icon of the section */}
      {leading ? (
        <div className="shrink-0">{leading}</div>
      ) : icon ? (
        <PageIcon name={typeof icon === 'string' ? icon : undefined} />
      ) : null}
      <div className="page-header-main">
        <WorkspaceEyebrow title={title} />
        {breadcrumbs && breadcrumbs.length > 0 ? (
          <div className="mb-[var(--sp-1)]">
            <Breadcrumb items={breadcrumbs} />
          </div>
        ) : null}
        {/* The arrow sits on the title line so it lines up with the title text. */}
        <div className="flex items-center gap-[var(--space-2)]">
          {backHref ? (
            <Link
              href={backHref}
              aria-label={staffCopy.back}
              className="no-print page-header-back"
              data-testid="page-header-back"
            >
              <ArrowLeft aria-hidden="true" className="size-[var(--size-icon-menu)]" />
            </Link>
          ) : backToPrevious ? (
            <HistoryBackButton fallbackHref={backToPrevious} />
          ) : null}
          <h1 className="type-title text-foreground">{title}</h1>
        </div>
        {description ? (
          <p className="page-header-text text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </header>
  );
}
