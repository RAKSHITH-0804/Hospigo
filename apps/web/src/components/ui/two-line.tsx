import type { ReactNode } from 'react';

/** A table cell of two lines: the main thing, and a quiet second line under it. */
export function TwoLine({ primary, secondary }: { primary: ReactNode; secondary?: ReactNode }) {
  return (
    <span className="ui-two-line">
      <strong>{primary}</strong>
      {secondary ? <small>{secondary}</small> : null}
    </span>
  );
}
