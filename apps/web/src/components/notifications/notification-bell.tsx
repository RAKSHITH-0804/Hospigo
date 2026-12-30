'use client';

import { BadgePercent, Ban, CalendarClock, ReceiptText, ScanLine, Stethoscope } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ComponentType } from 'react';
import { useNotifications } from '@/components/notifications/notifications-provider';
import type { NotificationIcon } from '@/config/notifications';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';

const copy = staffCopy.notifications;

const ICONS: Record<
  NotificationIcon,
  ComponentType<{ className?: string; 'aria-hidden'?: true }>
> = {
  refund: ReceiptText,
  leave: CalendarClock,
  report: ScanLine,
  cancel: Ban,
  discount: BadgePercent,
  fee: Stethoscope,
};

/**
 * The bell in the top bar: one badge with the total, and a panel that lists every kind this person is asked about with
 * its number and a link. "Nothing new" when all are zero. Escape and a click outside close it; the bell and the links
 * are reachable with the keyboard. Not drawn for a person who is asked about nothing.
 */
export function NotificationBell() {
  const { enabled, counts, total } = useNotifications();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    function onKey(event: KeyboardEvent) {
      if (typeof event.key !== 'string') return;
      if (event.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    }
    function onPointer(event: MouseEvent) {
      if (wrap.current && !wrap.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [open]);

  if (enabled.length === 0) {
    return null;
  }
  const hasTotal = total > 0;
  return (
    <div
      ref={wrap}
      className="notification-bell"
      onBlur={(event) => {
        // tabbing out of the bell and its panel closes the panel
        if (open && !wrap.current?.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="approvals-bell"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={hasTotal ? fill(copy.bellCount, { count: total }) : copy.bellNone}
        title={copy.bell}
        onClick={() => setOpen((o) => !o)}
      >
        <svg
          viewBox="0 0 24 24"
          width="100%"
          height="100%"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {hasTotal ? <span className="count-badge">{total}</span> : null}
      </button>
      {open ? (
        <div id={panelId} role="region" aria-label={copy.panelTitle} className="notification-panel">
          <p className="shell-menu-head shell-menu-head-title">{copy.panelTitle}</p>
          {total === 0 ? <p className="notification-nothing">{copy.nothing}</p> : null}
          <ul className="notification-list">
            {enabled.map((source) => {
              const Icon = ICONS[source.icon];
              const count = counts[source.id] ?? 0;
              const isEmpty = count === 0;
              const words = copy.sources[source.id]!;
              return (
                <li key={source.id}>
                  <Link
                    href={source.href}
                    className="notification-row"
                    data-empty={isEmpty ? '' : undefined}
                    onClick={() => setOpen(false)}
                  >
                    <span className="notification-row-tile">
                      <Icon aria-hidden className="notification-row-icon" />
                    </span>
                    <span className="notification-row-text">
                      <span className="notification-row-title">{words.title}</span>
                      <span className="notification-row-detail">{fill(words.line, { count })}</span>
                    </span>
                    <span className="notification-row-count">{count}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
