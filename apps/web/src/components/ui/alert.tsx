import { CircleCheck, CircleX, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

const ICON = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleX } as const;

/**
 * One message box for the whole app. The tone changes the colour AND the icon, and the text carries
 * the meaning (never colour alone). Warnings and errors are announced at once (role alert), the rest
 * politely (role status).
 */
export function Alert({
  tone = 'info',
  title,
  children,
  className,
}: {
  tone?: AlertTone;
  title?: string;
  children?: ReactNode;
  className?: string;
}) {
  const Icon = ICON[tone];
  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
      data-slot="alert"
      data-tone={tone}
      className={cn('kit-alert', className)}
    >
      <Icon aria-hidden="true" className="kit-alert-icon size-4" />
      <div className="kit-alert-body">
        {title ? <p className="kit-alert-title">{title}</p> : null}
        {children ? <div>{children}</div> : null}
      </div>
    </div>
  );
}
