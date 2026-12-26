import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * A number block (label, big value, one hint line). With `href` the whole block is a link, with
 * `onClick` a button, otherwise plain. Only pass a link when the person may open that screen.
 */
export function StatCard({
  label,
  value,
  hint,
  href,
  onClick,
  className,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  href?: string;
  onClick?: () => void;
  className?: string;
  /** A decorative icon in a tinted tile beside the number (the dashboard tiles). */
  icon?: ReactNode;
}) {
  const text = (
    <>
      <span className="kit-stat-label">{label}</span>
      <span className="kit-stat-value">{value}</span>
      {hint ? <span className="kit-stat-hint">{hint}</span> : null}
    </>
  );
  const body = icon ? (
    <>
      {icon}
      <span className="kit-stat-main">{text}</span>
    </>
  ) : (
    text
  );
  const classes = cn('kit-stat', className);
  if (href) {
    return (
      <Link href={href} className={classes} data-slot="stat-card">
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" className={cn(classes, 'text-left')} onClick={onClick}>
        {body}
      </button>
    );
  }
  return (
    <div className={classes} data-slot="stat-card">
      {body}
    </div>
  );
}
