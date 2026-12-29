import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** The tint of an icon tile: chosen by what the number means (see ToneName in the dashboard). */
export type ToneName = 'blue' | 'green' | 'amber' | 'rose' | 'violet';

/**
 * A number block (icon tile, label, big value, one hint line). With `href` the whole block is a link,
 * with `onClick` a button, otherwise plain. Only pass a link when the person may open that screen.
 *
 * `layout="row"` (list pages, the default): the tile beside the label and value.
 * `layout="stacked"` (dashboard): tile, label, value under one another. A money amount stays stacked.
 * Put several in a `StatRow` so they line up.
 */
export function StatCard({
  label,
  value,
  hint,
  href,
  onClick,
  className,
  icon,
  tone = 'blue',
  layout = 'row',
  money,
  testId,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  href?: string;
  onClick?: () => void;
  className?: string;
  /** The glyph (a lucide icon element); the card draws the tinted tile around it. */
  icon?: ReactNode;
  tone?: ToneName;
  layout?: 'row' | 'stacked';
  /** A money amount: smaller figures, never split, always stacked. */
  money?: boolean;
  testId?: string;
}) {
  const body = (
    <>
      {icon ? (
        <span className={`kit-stat-tile tone-${tone}`} aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="kit-stat-main">
        <span className="kit-stat-label">{label}</span>
        <span className="kit-stat-value">{value}</span>
        {hint ? <span className="kit-stat-hint">{hint}</span> : null}
      </span>
    </>
  );
  const shared = {
    className: cn('kit-stat', money && 'kit-stat-money', className),
    'data-layout': money ? 'stacked' : layout,
    'data-slot': 'stat-card',
    'data-testid': testId,
  };
  if (href) {
    return (
      <Link href={href} {...shared}>
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} {...shared}>
        {body}
      </button>
    );
  }
  return <div {...shared}>{body}</div>;
}
