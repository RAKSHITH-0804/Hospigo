'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { RADIOLOGY_ROUTES, type ReportNotices } from '@/lib/radiology/types';

const copy = staffCopy.radiology.notices;

type Value = { count: number; reportsByVisit: ReadonlyMap<string, number> };
const EMPTY: Value = { count: 0, reportsByVisit: new Map() };
const Notices = createContext<Value>(EMPTY);

/** The doctor's unseen "New scan report" notices: how many, and how many per visit. Empty for everyone else. */
export const useReportNotices = (): Value => useContext(Notices);

/**
 * For a doctor who may read scan reports: asks the API for the unseen "New scan report" notices now and every few seconds
 * (a light poll, like the refund requests). The numbers come from the API only; opening a report clears its notice there.
 */
export function ReportNoticesProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const [data, setData] = useState<ReportNotices | null>(null);
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let stopped = false;
    async function load() {
      try {
        const response = await fetch(RADIOLOGY_ROUTES.notices, { cache: 'no-store' });
        if (!response.ok || stopped) {
          return;
        }
        const json = (await response.json()) as Partial<ReportNotices>;
        if (typeof json.count === 'number' && Array.isArray(json.visits)) {
          setData({ count: json.count, visits: json.visits });
        }
      } catch {
        // a failed poll just means the numbers stay as they were
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), opdWebConfig.approvalsPollSeconds * 1000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [enabled]);
  const value = useMemo<Value>(
    () =>
      enabled && data
        ? {
            count: data.count,
            reportsByVisit: new Map(data.visits.map((v) => [v.visitId, v.reports])),
          }
        : EMPTY,
    [enabled, data],
  );
  return <Notices.Provider value={value}>{children}</Notices.Provider>;
}

/** A number badge on the OPD menu item, not there at zero. */
export function ReportNoticesBadge() {
  const { count } = useReportNotices();
  if (count <= 0) {
    return null;
  }
  return (
    <span className="count-badge" aria-label={fill(copy.menuLabel, { count })}>
      {count}
    </span>
  );
}

/** The chip on a queue row whose visit has a new scan report (nothing when there is none). */
export function ReportNoticeChip({ visitId }: { visitId: string }) {
  const { reportsByVisit } = useReportNotices();
  const reports = reportsByVisit.get(visitId) ?? 0;
  if (reports <= 0) {
    return null;
  }
  return (
    <Badge variant="info" aria-label={fill(copy.chipCount, { count: reports })}>
      {copy.chip}
    </Badge>
  );
}
