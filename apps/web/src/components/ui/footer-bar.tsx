import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** The bar at the foot of a long working screen: a quiet note at the left, the buttons at the right. */
export function FooterBar({
  note,
  children,
  sticky = true,
  className,
}: {
  note?: ReactNode;
  children: ReactNode;
  sticky?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('ui-footer-bar no-print', sticky && 'ui-footer-bar-sticky', className)}>
      <div className="ui-footer-note">{note}</div>
      <div className="ui-footer-actions">{children}</div>
    </div>
  );
}
