import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * One measurement in a small tile: name, value, unit. When it is being entered, pass the input as
 * `children` and it takes the place of the value.
 */
export function VitalTile({
  label,
  value,
  unit,
  children,
  footer,
}: {
  label: string;
  value?: ReactNode;
  unit?: string;
  children?: ReactNode;
  /** A flag or a history under the unit. */
  footer?: ReactNode;
}) {
  return (
    <div className="ui-vital">
      <span className="ui-vital-label">{label}</span>
      {children ?? <strong className="ui-vital-value">{value}</strong>}
      {unit ? <span className="ui-vital-unit">{unit}</span> : null}
      {footer}
    </div>
  );
}

/** `auto`: one row where there is room (vitals page). `consult`: six across, three in a narrow column. */
export function VitalTiles({
  children,
  columns = 'auto',
  className,
}: {
  children: ReactNode;
  columns?: 'auto' | 'consult';
  /** An extra name on the grid (a screen's own tile width). */
  className?: string;
}) {
  return (
    <div className="ui-vitals-wrap">
      <div className={cn('ui-vitals', className)} data-columns={columns}>
        {children}
      </div>
    </div>
  );
}
