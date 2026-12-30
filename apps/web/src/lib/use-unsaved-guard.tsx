'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { staffCopy } from '@/config/staff-copy';
import { goToAddress } from '@/lib/auth/navigate';

/**
 * The guards of the parts that have unsaved changes right now, for code outside them. The newest one asks; when it
 * goes, the one before it still does.
 */
const activeGuards: Array<(action: () => void) => void> = [];

/** Runs `action` after the unsaved-changes question when a page has changes, at once otherwise. */
export function runWithLeaveGuard(action: () => void): void {
  const activeGuard = activeGuards[activeGuards.length - 1];
  if (activeGuard) {
    activeGuard(action);
  } else {
    action();
  }
}

/**
 * Warns before unsaved changes are lost. While `dirty` is true:
 *  - closing or reloading the tab asks the browser's own question (beforeunload);
 *  - a click on a link to another page of this site opens our "Leave without saving?" dialog first;
 *  - `guard(action)` lets code (for example a tab switch) ask the same question before it runs.
 * Render `dialog` somewhere in the page. Going Back in the browser cannot be held back; the tab
 * close and reload question covers a leave, and the page says plainly that changes are not saved.
 */
export function useUnsavedGuard(dirty: boolean): {
  guard: (action: () => void) => void;
  dialog: ReactNode;
} {
  const [pending, setPending] = useState<(() => void) | null>(null);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!dirty) {
      return;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const link = (event.target as Element | null)?.closest?.(
        'a[href]',
      ) as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || link.hasAttribute('download')) {
        return;
      }
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) {
        return;
      }
      const target = `${url.pathname}${url.search}${url.hash}`;
      const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (target === here) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setPending(() => () => goToAddress(target));
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);

  const guard = useCallback((action: () => void) => {
    if (dirtyRef.current) {
      setPending(() => action);
    } else {
      action();
    }
  }, []);

  useEffect(() => {
    if (!dirty) {
      return;
    }
    activeGuards.push(guard);
    return () => {
      activeGuards.splice(activeGuards.indexOf(guard), 1);
    };
  }, [dirty, guard]);

  const copy = staffCopy.hqUi.unsaved;
  const dialog = pending ? (
    <ConfirmDialog
      title={copy.title}
      destructive
      confirmLabel={copy.leave}
      cancelLabel={copy.stay}
      onCancel={() => setPending(null)}
      onConfirm={() => {
        const action = pending;
        setPending(null);
        action();
      }}
    >
      {copy.body}
    </ConfirmDialog>
  ) : null;

  return { guard, dialog };
}
