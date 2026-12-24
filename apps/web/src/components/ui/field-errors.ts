'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** What is wrong with the fields of one form: a short line by field name. */
export type FieldErrors = Record<string, string | undefined>;

/** One check that failed: the field, the sentence for the banner and the short line under the field. */
export type Failed = readonly [field: string, message: string, line: string];

/** What stopped a form: the banner says the first failure, every bad field gets its own line. */
export type Refusal = { message: string; fields: FieldErrors };

/** The checks in the order the banner reads them; null when none of them failed. */
export function refusalOf(...checks: ReadonlyArray<Failed | '' | false | null | undefined>) {
  const failed = checks.filter((c): c is Failed => Array.isArray(c));
  const first = failed[0];
  if (!first) return null;
  return {
    message: first[1],
    fields: Object.fromEntries(failed.map(([field, , line]) => [field, line])),
  } as Refusal;
}

/**
 * A window says a refusal once: on the box it is about, or at the top when it is about no box.
 * `whole` puts the full sentence on the box, for a refusal whose short line would say less than it.
 */
export function oneMessage(
  fields: FieldErrors,
  message: string,
  whole = false,
): { banner: string | null; fields: FieldErrors } {
  const marks = Object.values(fields).some(Boolean);
  return {
    banner: marks ? null : message,
    fields: whole
      ? Object.fromEntries(Object.entries(fields).map(([box, line]) => [box, line && message]))
      : fields,
  };
}

const BAD = '[aria-invalid="true"]';
const FOCUSABLE = 'input, select, textarea, button';

/**
 * The field errors of one form. Put `box` on the element around the fields: after a refusal the first bad field
 * (in page order) is focused and brought into view.
 */
export function useFieldErrors<T extends HTMLElement = HTMLFormElement>(selector: string = BAD) {
  const [errors, setErrors] = useState<FieldErrors>({});
  const box = useRef<T>(null);
  const wanted = useRef(false);

  // the fields are switched off while a change is being saved: wait for the render that can take the focus
  useEffect(() => {
    if (!wanted.current) return;
    const bad = box.current?.querySelector<HTMLElement>(selector);
    if (!bad) return;
    const target = bad.matches(FOCUSABLE)
      ? bad
      : (bad.querySelector<HTMLElement>(FOCUSABLE) ?? bad);
    if (target.matches(':disabled')) return;
    wanted.current = false;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: 'center' });
  });

  /** Replace what is shown; `{}` clears everything. */
  const show = useCallback((next: FieldErrors) => {
    wanted.current = Object.values(next).some(Boolean);
    setErrors(next);
  }, []);

  /** The person is putting a field right: its line goes. */
  const clear = useCallback((...fields: string[]) => {
    setErrors((now) =>
      fields.some((f) => now[f])
        ? { ...now, ...Object.fromEntries(fields.map((f) => [f, undefined])) }
        : now,
    );
  }, []);

  return { errors, show, clear, box };
}
