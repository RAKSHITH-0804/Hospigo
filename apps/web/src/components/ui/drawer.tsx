'use client';

import { X } from 'lucide-react';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { overlayKeyDown, useOverlayLifecycle } from '@/components/ui/dialog-behavior';
import { staffCopy } from '@/config/staff-copy';

/**
 * A panel that slides in from the left (the phone menu). Same rules as the dialog: the page behind is
 * inert, Tab stays inside, Escape or a tap on the dimmed area closes it, focus goes back to the opener.
 * Render it only while it is open.
 */
export function Drawer({
  label,
  onClose,
  children,
  closeLabel = staffCopy.kit.closeMenu,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  closeLabel?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  useOverlayLifecycle(rootRef, panelRef);

  return (
    <div
      ref={rootRef}
      className="kit-drawer-root"
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) =>
        overlayKeyDown(event, panelRef.current, onClose)
      }
    >
      <button
        type="button"
        className="kit-drawer-backdrop"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
      />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="kit-drawer"
      >
        <button
          type="button"
          className="kit-drawer-close"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <X aria-hidden="true" className="size-[var(--size-icon-menu)]" />
        </button>
        {children}
      </aside>
    </div>
  );
}
