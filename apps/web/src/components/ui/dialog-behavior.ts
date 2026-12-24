'use client';

import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Makes everything outside `root` inert (not clickable, not focusable, hidden from screen readers)
 * by marking the siblings of `root` and of each of its ancestors. Returns the function that undoes it.
 * Used by the dialog and the drawer, so the page behind cannot be reached while they are open.
 */
export function makeOthersInert(root: HTMLElement): () => void {
  const changed: HTMLElement[] = [];
  let node: HTMLElement | null = root;
  while (node && node !== document.body) {
    const parent: HTMLElement | null = node.parentElement;
    if (!parent) {
      break;
    }
    for (const sibling of Array.from(parent.children)) {
      if (sibling !== node && sibling instanceof HTMLElement && !sibling.hasAttribute('inert')) {
        sibling.setAttribute('inert', '');
        changed.push(sibling);
      }
    }
    node = parent;
  }
  return () => {
    for (const element of changed) {
      element.removeAttribute('inert');
    }
  };
}

/**
 * The life cycle of an overlay: the page cannot scroll or be used behind it, focus moves in, and goes
 * back to what opened it when it closes. `root` is the full-screen element, `panel` the dialog itself.
 */
export function useOverlayLifecycle(
  root: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
): void {
  // Taken while rendering, before a field with autoFocus can take focus: this is what opened the overlay.
  const openerRef = useRef<HTMLElement | null>(null);
  if (openerRef.current === null && typeof document !== 'undefined') {
    openerRef.current = document.activeElement as HTMLElement | null;
  }
  useEffect(() => {
    const opener = openerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const release = root.current ? makeOthersInert(root.current) : () => undefined;
    // A control marked data-autofocus gets the focus; otherwise the first control does.
    const wanted = panel.current?.querySelector<HTMLElement>('[data-autofocus]');
    if (wanted) {
      wanted.focus();
    } else if (!panel.current?.contains(document.activeElement)) {
      panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    }
    return () => {
      release();
      document.body.style.overflow = previousOverflow;
      opener?.focus?.();
    };
  }, [root, panel]);
}

/**
 * Keys of an overlay: Escape closes it (unless a calendar inside it is open and takes Escape first)
 * and Tab stays inside the panel.
 */
export function overlayKeyDown(
  event: ReactKeyboardEvent<HTMLElement>,
  panel: HTMLElement | null,
  onClose: () => void,
): void {
  if (!panel) {
    return;
  }
  if (typeof event.key !== 'string') return;
  if (event.key === 'Escape') {
    if (panel.querySelector('[role="dialog"]')) {
      return;
    }
    event.stopPropagation();
    onClose();
    return;
  }
  if (event.key !== 'Tab') {
    return;
  }
  const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (items.length === 0) {
    event.preventDefault();
    return;
  }
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const active = document.activeElement;
  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
