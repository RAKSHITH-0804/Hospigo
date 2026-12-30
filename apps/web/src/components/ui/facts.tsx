import { Fragment, type ReactNode } from 'react';

/**
 * One fact of a context line (a phone number, a UHID, an IP number, an amount) that never breaks in the middle.
 * Its spaces become non-breaking ones. A browser also breaks after a hyphen or a slash, so a value with one gets a
 * box of its own that does not wrap (the characters stay as they are, so a copied UHID is still found by search).
 */
export function whole(value: string): ReactNode {
  return /[-/]/.test(value) ? (
    <span className="whitespace-nowrap">{value}</span>
  ) : (
    value.replace(/ /g, '\u00a0')
  );
}

/** The facts of a context line with " · " between them (empty ones are left out); it wraps between facts. */
export function factLine(facts: readonly ReactNode[]): ReactNode {
  return facts
    .filter((fact) => fact !== null && fact !== undefined && fact !== false && fact !== '')
    .map((fact, index) => (
      <Fragment key={index}>
        {index > 0 ? ' · ' : null}
        {fact}
      </Fragment>
    ));
}
