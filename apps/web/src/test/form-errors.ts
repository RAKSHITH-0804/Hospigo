/** How a spec reads a stopped form: the message at the top, and the line under each field. */

/** Every message box on the page, top to bottom (the lines under the fields are not among them). */
export const banners = (scope: ParentNode = document.body): string[] =>
  [...scope.querySelectorAll('[data-slot="alert"]')].map((e) => e.textContent ?? '');

export const banner = (scope?: ParentNode): string | null => banners(scope)[0] ?? null;

/** The line a field points at, read through its own aria wiring; null when the field is not marked. */
export function lineOf(control: Element): string | null {
  if (control.getAttribute('aria-invalid') !== 'true') return null;
  const id = control.getAttribute('aria-describedby');
  return id ? (document.getElementById(id)?.textContent ?? null) : null;
}
