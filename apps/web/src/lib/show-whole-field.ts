/**
 * A browser keeps only the typing cursor clear of a bar pinned to the bottom of the screen, so a box that
 * takes focus can stay half under it. Brings the whole box above the bar, when it fits there.
 */
export function showWholeField(bar: HTMLElement | null, target: EventTarget): void {
  if (!bar || !(target instanceof HTMLElement) || !target.matches('input, textarea, select')) {
    return;
  }
  const box = target.getBoundingClientRect();
  const barTop = bar.getBoundingClientRect().top;
  if (box.bottom > barTop && box.height < barTop) {
    target.scrollIntoView?.({ block: 'nearest' });
  }
}
