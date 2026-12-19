'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  NOTIFICATION_SOURCES,
  type NotificationId,
  type NotificationSource,
} from '@/config/notifications';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';

const TOAST_MS = 8000;
const copy = staffCopy.notifications;

type Value = {
  /** The kinds this person is asked about (the bell lists these). */
  enabled: readonly NotificationSource[];
  /** The number of each kind (0 until the first answer). */
  counts: Readonly<Partial<Record<NotificationId, number>>>;
  /** The last answer of each kind as it came (the scan-report notices carry their visits). */
  answers: Readonly<Partial<Record<NotificationId, unknown>>>;
  /** The one number on the bell. */
  total: number;
};

const EMPTY: Value = { enabled: [], counts: {}, answers: {}, total: 0 };
const Notifications = createContext<Value>(EMPTY);

export const useNotifications = (): Value => useContext(Notifications);

/** The number of one kind (0 when this person is not asked about it). */
export const useNotificationCount = (id: NotificationId): number =>
  useContext(Notifications).counts[id] ?? 0;

/**
 * ONE poll for every kind this person is asked about: now and every few seconds it asks each route for its number
 * and keeps the last good one (a failed or odd answer changes nothing). There is no push channel for staff yet.
 * A message appears when a kind that asks for it (refund requests) rises. The numbers come from the API only.
 */
export function NotificationsProvider({
  enabledIds,
  children,
}: {
  enabledIds: readonly NotificationId[];
  children: ReactNode;
}) {
  const key = enabledIds.join(',');
  const enabled = useMemo(
    () => NOTIFICATION_SOURCES.filter((s) => enabledIds.includes(s.id)),
    [key],
  );
  const [counts, setCounts] = useState<Partial<Record<NotificationId, number>>>({});
  const [answers, setAnswers] = useState<Partial<Record<NotificationId, unknown>>>({});
  const [toast, setToast] = useState<string | null>(null);
  const last = useRef<Partial<Record<NotificationId, number>>>({});

  useEffect(() => {
    if (enabled.length === 0) {
      return undefined;
    }
    let stopped = false;
    async function ask(source: NotificationSource) {
      try {
        const response = await fetch(source.endpoint, { cache: 'no-store' });
        if (!response.ok || stopped) {
          return;
        }
        const answer: unknown = await response.json();
        const next = source.readCount(answer);
        if (next === null || stopped) {
          return;
        }
        const before = last.current[source.id];
        if (source.toastOnRise && before !== undefined && next > before) {
          setToast(copy.sources[source.id]?.toast ?? null);
          window.setTimeout(() => setToast(null), TOAST_MS);
        }
        last.current[source.id] = next;
        setCounts((c) => ({ ...c, [source.id]: next }));
        setAnswers((a) => ({ ...a, [source.id]: answer }));
      } catch {
        // a failed poll just means the number stays as it was
      }
    }
    const load = () => void Promise.all(enabled.map(ask));
    load();
    const timer = window.setInterval(load, opdWebConfig.approvalsPollSeconds * 1000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [enabled]);

  const value = useMemo<Value>(() => {
    const own = Object.fromEntries(enabled.map((s) => [s.id, counts[s.id] ?? 0]));
    return {
      enabled,
      counts: own,
      answers,
      total: Object.values(own).reduce((sum, n) => sum + n, 0),
    };
  }, [enabled, counts, answers]);

  return (
    <Notifications.Provider value={enabled.length === 0 ? EMPTY : value}>
      {children}
      {toast ? (
        <p role="status" className="approvals-toast type-label">
          {toast}
        </p>
      ) : null}
    </Notifications.Provider>
  );
}
