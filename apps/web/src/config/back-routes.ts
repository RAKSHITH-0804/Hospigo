/**
 * Where the shared Back button goes when there is no earlier page in this visit (a page opened
 * directly, in a new tab, or after a refresh). One rule per page route of the staff app (/app) and the
 * HQ app (/admin); the first rule that matches wins. `null` means no Back button (the two home pages).
 * Every rule points to a route that exists and is never the page itself, so Back cannot loop.
 * A test lists all page routes of the app and fails when one has no rule.
 */
export const BACK_RULES: ReadonlyArray<readonly [RegExp, string | null]> = [
  // HQ
  [/^\/admin$/, null],
  [/^\/admin\/library\/[^/]+$/, '/admin/library'],
  [/^\/admin\/hospitals\/[^/]+$/, '/admin'],
  [/^\/admin\/[^/]+$/, '/admin'],
  // staff app
  [/^\/app$/, null],
  [/^\/app\/opd\/visits\/[^/]+\/[^/]+$/, '/app/opd'],
  [/^\/app\/opd\/[^/]+$/, '/app/opd'],
  [/^\/app\/opd$/, '/app'],
  [/^\/app\/pharmacy\/prescriptions\/[^/]+\/print$/, '/app/pharmacy'],
  [/^\/app\/pharmacy\/bills\/[^/]+\/print$/, '/app/pharmacy'],
  [/^\/app\/pharmacy\/dues\/receipts\/[^/]+\/print$/, '/app/pharmacy'],
  [/^\/app\/pharmacy\/returns\/new$/, '/app/pharmacy'],
  [/^\/app\/pharmacy\/returns\/[^/]+\/print$/, '/app/pharmacy'],
  [/^\/app\/pharmacy\/counter$/, '/app/pharmacy'],
  [/^\/app\/pharmacy\/purchase-orders\/[^/]+\/print$/, '/app/pharmacy'],
  [/^\/app\/patients\/new$/, '/app/patients'],
  [/^\/app\/patients\/[^/]+\/visits\/new$/, '/app/patients'],
  [/^\/app\/patients\/[^/]+\/[^/]+$/, '/app/patients'],
  [/^\/app\/patients\/[^/]+$/, '/app/patients'],
  [/^\/app\/patients$/, '/app'],
  // a new admission and a patient file go back to the Admissions list
  [/^\/app\/ipd\/admissions\/[^/]+$/, '/app/ipd/admissions'],
  // Administration has no landing page: Back from one of its pages goes to the dashboard
  [/^\/app\/administration\/[^/]+$/, '/app'],
  // a settings page goes back to the Settings hub
  [/^\/app\/settings\/[^/]+$/, '/app/settings'],
  [/^\/app\/[^/]+(\/[^/]+)?$/, '/app'],
];

export function normalizePath(path: string): string {
  const clean = path.split('?')[0]!.split('#')[0]!;
  return clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
}

/** The sensible parent of a page, or null when the page has no Back button (or no rule). */
export function fallbackParent(pathname: string): string | null {
  const path = normalizePath(pathname);
  for (const [pattern, parent] of BACK_RULES) {
    if (pattern.test(path)) {
      return parent === path ? null : parent;
    }
  }
  return null;
}

/** True for the pages that never show the Back button (the section home pages). */
export function hasNoBack(pathname: string): boolean {
  const path = normalizePath(pathname);
  return BACK_RULES.some(([pattern, parent]) => parent === null && pattern.test(path));
}
