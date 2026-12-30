'use client';

import { X } from 'lucide-react';
import { PageTitleProvider } from '@/components/settings/page-title';
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { overlayKeyDown, useOverlayLifecycle } from '@/components/ui/dialog-behavior';
import { Button } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';

/**
 * A pop-up dialog. The page behind is dimmed and cannot be used until it closes. It closes with the
 * Close button, the Escape key or a click on the dimmed area (not on a click inside). Focus moves
 * into it, Tab stays inside it, the page behind is inert, and focus returns to what opened it. The caller shows it only while
 * it should be open (render it conditionally).
 */
export function Modal({
  title,
  onClose,
  children,
  narrow,
  wide,
  size,
  footer,
  form,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  narrow?: boolean;
  /** A window with a table, a grid of rows, a designer or a long two-column form. */
  wide?: boolean;
  /** "small" for a window of two or three boxes. */
  size?: 'small';
  /** Save and Cancel, aligned right, under the body (a form window). */
  footer?: ReactNode;
  /** The body holds a form: taller controls and 14 point text, the same as a form card. */
  form?: boolean;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const rootRef = useRef<HTMLDivElement>(null);
  useOverlayLifecycle(rootRef, panelRef);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    overlayKeyDown(event, panelRef.current, () => onCloseRef.current());
  }

  return (
    <div
      ref={rootRef}
      className="modal-backdrop"
      onMouseDown={(event) => {
        // a calendar open inside takes this click: it closes itself and the window stays, as with Escape
        if (
          event.target === event.currentTarget &&
          !panelRef.current?.querySelector('[role="dialog"]')
        ) {
          onClose();
        }
      }}
      onKeyDown={onKeyDown}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'modal-panel',
          narrow ? 'modal-panel-narrow' : undefined,
          size === 'small' ? 'modal-panel-small' : undefined,
          wide ? 'modal-panel-wide' : undefined,
        )}
      >
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="modal-close"
            aria-label={staffCopy.modal.close}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <div className={cn('modal-body', form && 'modal-body-form')}>
          <PageTitleProvider title={title}>{children}</PageTitleProvider>
        </div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}
