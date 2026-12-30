import type { ReactNode } from 'react';

/** A queue token in a small tinted chip. `label` names it for screen readers. */
export function TokenChip({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <span className="ui-token tone-blue">
      {label ? <span className="sr-only">{label} </span> : null}
      {children}
    </span>
  );
}
