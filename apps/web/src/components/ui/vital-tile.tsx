import type { ReactNode } from 'react';

/**
 * One measurement in a small tile: name, value, unit. When it is being entered, pass the input as
 * `children` and it takes the place of the value.
 */
export function VitalTile({
  label,
  value,
  unit,
  children,
}: {
  label: string;
  value?: ReactNode;
  unit?: string;
  children?: ReactNode;
}) {
  return (
    <div className="ui-vital">
      <span className="ui-vital-label">{label}</span>
      {children ?? <strong className="ui-vital-value">{value}</strong>}
      {unit ? <span className="ui-vital-unit">{unit}</span> : null}
    </div>
  );
}

/** `auto`: one row where there is room (vitals page). `consult`: six across, three in a narrow column. */
export function VitalTiles({
  children,
  columns = 'auto',
}: {
  children: ReactNode;
  columns?: 'auto' | 'consult';
}) {
  return (
    <div className="ui-vitals-wrap">
      <div className="ui-vitals" data-columns={columns}>
        {children}
      </div>
    </div>
  );
}
