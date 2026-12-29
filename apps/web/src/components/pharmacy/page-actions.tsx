'use client';

import { Plus } from 'lucide-react';
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * The place at the right of the Pharmacy page header. A list screen owns its buttons (and their dialogs) but the
 * approved design shows them beside the page title, so they are drawn there through this slot.
 * `undefined`: no header around (a screen rendered on its own); `null`: the header is not on screen yet.
 */
const PageActionsSlot = createContext<HTMLElement | null | undefined>(undefined);

export const PageActionsProvider = PageActionsSlot.Provider;

export function PageActions({ children }: { children: ReactNode }) {
  const slot = useContext(PageActionsSlot);
  if (slot === undefined) return <div className="cluster">{children}</div>;
  return slot ? createPortal(children, slot) : null;
}

/** The plus sign of a button that makes something new. */
export function NewIcon() {
  return <Plus aria-hidden="true" data-icon="inline-start" />;
}
