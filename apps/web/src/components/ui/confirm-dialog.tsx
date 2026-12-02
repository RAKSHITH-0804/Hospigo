'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { staffCopy } from '@/config/staff-copy';

/**
 * Asks before something that is hard to undo (switching a module off, deactivating a person). It is
 * a Modal, so focus is trapped, Escape cancels and the page behind is inert. Render it only while
 * the question is open.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel = staffCopy.kit.confirm,
  cancelLabel = staffCopy.kit.cancel,
  destructive,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel} narrow>
      <div className="flex flex-col gap-[var(--sp-4)]">
        {children ? <div className="type-label">{children}</div> : null}
        <div className="flex flex-wrap justify-end gap-[var(--sp-2)]">
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={destructive ? 'danger' : 'default'}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
