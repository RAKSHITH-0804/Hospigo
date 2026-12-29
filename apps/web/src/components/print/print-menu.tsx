'use client';

import { ChevronDown, Printer } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { buttonVariants } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import type { VisitListResponse } from '@/lib/opd/types';
import { patientPath, patientsApi } from '@/lib/patients/client';
import { printDirect, printPaths } from '@/lib/print/direct-print';
import { cn } from '@/lib/utils';

const copy = staffCopy.patients.printMenu;

const ITEM_SELECTOR = '[role="menuitem"]:not([disabled])';

type LastVisit =
  { status: 'loading' } | { status: 'none' } | { status: 'error' } | { status: 'ok'; id: string };

/** The state of the floating panel: where it sits (fixed, from the trigger's edges). */
type Place = { top: number | null; bottom: number | null; right: number };

/**
 * The Print drop-down of the Patients list and of the patient page: a floating menu under its button (a portal
 * on the page body, so it never changes the height of a table row), with two items: the patient file label and
 * the fee receipt of the last visit (disabled with "No visit yet" when there is none). Choosing an item prints
 * it directly (hidden frame, no preview page). It flips upward near the bottom of the window, closes on a click
 * outside, Escape, a choice, a scroll or a resize, and the arrow keys, Home and End move between the items.
 */
export function PrintMenu({
  patientId,
  name,
  variant,
  onNotice,
}: {
  patientId: string;
  name: string;
  /** `icon`: the small round-cornered icon button of a table row; `button`: the labelled button of the page header. */
  variant: 'icon' | 'button';
  /** A short message for the screen (sent to the printer, could not load). */
  onNotice?: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const [lastVisit, setLastVisit] = useState<LastVisit>({ status: 'loading' });
  const [status, setStatus] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const requestRef = useRef(0);
  const menuId = useId();

  const notify = useCallback(
    (text: string) => {
      setStatus(text);
      onNotice?.(text);
    },
    [onNotice],
  );

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setPlace(null);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  function openMenu() {
    const trigger = triggerRef.current;
    if (!trigger) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    setPlace({ top: rect.bottom + 4, bottom: null, right: window.innerWidth - rect.right });
    setOpen(true);
    // the last visit decides whether the fee receipt can be printed
    const id = ++requestRef.current;
    setLastVisit({ status: 'loading' });
    void patientsApi<VisitListResponse>(`${patientPath(patientId)}/visits?page=1&pageSize=1`).then(
      (result) => {
        if (id !== requestRef.current) {
          return;
        }
        if (!result.ok) {
          setLastVisit({ status: 'error' });
          return;
        }
        const last = result.data.items[0];
        setLastVisit(last ? { status: 'ok', id: last.id } : { status: 'none' });
      },
    );
  }

  // Once the panel has its real height: flip it above the button when it would run off the bottom.
  useLayoutEffect(() => {
    if (!open || !place || place.top === null) {
      return;
    }
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const height = panel.offsetHeight;
    const roomBelow = window.innerHeight - rect.bottom;
    if (height + 8 > roomBelow && rect.top >= height + 8) {
      setPlace({ top: null, bottom: window.innerHeight - rect.top + 4, right: place.right });
    }
  }, [open, place]);

  // The first item takes the focus when the menu opens.
  useEffect(() => {
    if (open && panelRef.current && !panelRef.current.contains(document.activeElement)) {
      panelRef.current.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus({ preventScroll: true });
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (typeof event.key !== 'string') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    }
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) {
        close(false);
      }
    }
    // a floating panel would be left behind when the page moves under it. A scroll that was already
    // under way when the menu opened (the button being brought into view) does not move the button any more.
    const openedAt = triggerRef.current?.getBoundingClientRect().top ?? 0;
    const closeOnMove = (event: Event) => {
      const now = triggerRef.current?.getBoundingClientRect().top ?? 0;
      if (event.type === 'resize' || Math.abs(now - openedAt) > 1) close(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', closeOnMove);
    window.addEventListener('scroll', closeOnMove, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', closeOnMove);
      window.removeEventListener('scroll', closeOnMove, true);
    };
  }, [open, close]);

  function onPanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (typeof event.key !== 'string') return;
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);
    if (items.length === 0) {
      return;
    }
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => items[(index + items.length) % items.length]?.focus();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      go(at + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      go(at <= 0 ? -1 : at - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      go(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      go(-1);
    } else if (event.key === 'Tab') {
      close(false);
    }
  }

  async function choose(kind: 'fileLabel' | 'feeReceipt') {
    const visitId = lastVisit.status === 'ok' ? lastVisit.id : null;
    close(true);
    if (kind === 'fileLabel') {
      const result = await printDirect(printPaths.fileLabel(patientId));
      notify(result.ok ? copy.printing : copy.printFailed);
      return;
    }
    if (!visitId) {
      notify(copy.loadError);
      return;
    }
    const result = await printDirect(printPaths.feeReceipt(visitId));
    notify(result.ok ? copy.printing : copy.printFailed);
  }

  const style: CSSProperties | undefined = place
    ? {
        position: 'fixed',
        right: place.right,
        ...(place.top !== null ? { top: place.top } : { bottom: place.bottom ?? 0 }),
      }
    : undefined;

  const feeDisabled = lastVisit.status !== 'ok';
  const feeHint =
    lastVisit.status === 'none'
      ? copy.noVisit
      : lastVisit.status === 'loading'
        ? copy.checking
        : lastVisit.status === 'error'
          ? copy.loadError
          : copy.feeReceiptSize;

  const triggerLabel = staffCopy.patients.search.actions.print.replace('{name}', name);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={variant === 'icon' ? triggerLabel : undefined}
        title={variant === 'icon' ? triggerLabel : undefined}
        className={
          variant === 'icon'
            ? 'patient-action-button'
            : cn(buttonVariants({ variant: 'outline' }), 'touch-target gap-[var(--space-2)]')
        }
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(event) => {
          if (typeof event.key !== 'string') return;
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            openMenu();
          }
        }}
      >
        <Printer
          aria-hidden="true"
          className={variant === 'icon' ? 'patient-action-icon' : 'size-4'}
        />
        {variant === 'button' ? (
          <>
            {copy.trigger}
            <ChevronDown aria-hidden="true" className="size-4" />
          </>
        ) : null}
      </button>
      {status ? (
        <span className="sr-only" role="status">
          {status}
        </span>
      ) : null}
      {open && place
        ? createPortal(
            <div
              id={menuId}
              ref={panelRef}
              role="menu"
              aria-label={copy.menuLabel}
              className="print-menu-panel"
              style={style}
              onKeyDown={onPanelKeyDown}
            >
              <button
                type="button"
                role="menuitem"
                className="print-menu-item"
                data-testid="print-item-fileLabel"
                onClick={() => void choose('fileLabel')}
              >
                <span className="print-menu-item-title">{copy.fileLabel}</span>
                <span className="print-menu-item-hint">{copy.fileLabelSize}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="print-menu-item"
                data-testid="print-item-feeReceipt"
                disabled={feeDisabled}
                onClick={() => void choose('feeReceipt')}
              >
                <span className="print-menu-item-title">{copy.feeReceipt}</span>
                <span className="print-menu-item-hint">{feeHint}</span>
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
