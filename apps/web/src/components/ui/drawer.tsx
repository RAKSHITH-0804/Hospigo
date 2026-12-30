'use client';

import { X } from 'lucide-react';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { overlayKeyDown, useOverlayLifecycle } from '@/components/ui/dialog-behavior';
import { staffCopy } from '@/config/staff-copy';

/**
 * A panel that slides in: from the left (the phone menu) or from the right (`side="right"`: a quick
 * view or a long record, with a title and a footer). Same rules as the dialog: the page behind is
 * inert, Tab stays inside, Escape or a tap on the dimmed area closes it, focus goes back to the opener.
 * Render it only while it is open.
 */
export function Drawer({
  label,
  onClose,
  children,
  side = 'left',
  title,
  footer,
  closeLabel = side === 'right' ? staffCopy.modal.close : staffCopy.kit.closeMenu,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  side?: 'left' | 'right';
  /** The heading of a right drawer. */
  title?: string;
  /** Buttons at the foot of a right drawer. */
  footer?: ReactNode;
  closeLabel?: string;
}) {
  const right = side === 'right';
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  useOverlayLifecycle(rootRef, panelRef);

  return (
    <div
      ref={rootRef}
      className={right ? 'kit-drawer-root kit-drawer-root-right' : 'kit-drawer-root'}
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
        className={right ? 'kit-drawer-right' : 'kit-drawer'}
      >
        {right ? (
          <div className="kit-drawer-head">{title ? <h2>{title}</h2> : <span />}</div>
        ) : null}
        <button
          type="button"
          className="kit-drawer-close"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <X aria-hidden="true" className="size-[var(--size-icon-menu)]" />
        </button>
        {right ? <div className="kit-drawer-body">{children}</div> : children}
        {right && footer ? <div className="kit-drawer-foot">{footer}</div> : null}
      </aside>
    </div>
  );
}
