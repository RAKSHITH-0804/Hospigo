import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export type BadgeVariant = 'success' | 'warning' | 'info' | 'neutral' | 'danger' | 'navy';

const VARIANT_CLASS: Record<BadgeVariant, string> = {
  success: 'bg-[var(--badge-success)] text-[var(--badge-success-foreground)]',
  warning: 'bg-[var(--badge-warning)] text-[var(--badge-warning-foreground)]',
  info: 'bg-[var(--badge-info)] text-[var(--badge-info-foreground)]',
  neutral: 'bg-[var(--badge-neutral)] text-[var(--badge-neutral-foreground)]',
  danger: 'bg-[var(--badge-danger)] text-[var(--badge-danger-foreground)]',
  navy: 'bg-[var(--badge-navy)] text-[var(--badge-navy-foreground)]',
};

/** A status chip: a small dot in the chip's own ink before the word (`dot={false}` for a plain label). */
export const Badge = forwardRef<
  HTMLSpanElement,
  HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant; dot?: boolean }
>(function Badge({ className, variant = 'neutral', dot = true, ...props }, ref) {
  return (
    <span
      ref={ref}
      data-slot="badge"
      data-dot={dot || undefined}
      className={cn(
        'inline-flex items-center whitespace-nowrap',
        VARIANT_CLASS[variant],
        className,
      )}
      {...props}
    />
  );
});
