'use client';

import { useMemo } from 'react';
import { useNotifications } from '@/components/notifications/notifications-provider';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { radiologyReportFileHref, type ReportNotices } from '@/lib/radiology/types';

const copy = staffCopy.radiology.notices;

type Value = { count: number; reportsByVisit: ReadonlyMap<string, number> };
const EMPTY: Value = { count: 0, reportsByVisit: new Map() };

/**
 * The doctor's unseen "New scan report" notices: how many, and how many per visit. Empty for everyone else. The numbers
 * come from the one poll of the notifications provider (the kind scanReports in config/notifications.ts); opening a
 * report clears its notice in the API.
 */
export function useReportNotices(): Value {
  const { answers } = useNotifications();
  const answer = answers.scanReports as Partial<ReportNotices> | undefined;
  return useMemo<Value>(
    () =>
      answer && typeof answer.count === 'number' && Array.isArray(answer.visits)
        ? {
            // the badge sits on the OPD menu: inpatient reports are not there
            count:
              answer.count - (answer.admissions ?? []).reduce((total, a) => total + a.reports, 0),
            reportsByVisit: new Map(answer.visits.map((v) => [v.visitId, v.reports])),
          }
        : EMPTY,
    [answer],
  );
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

/**
 * For a doctor who may not open inpatient files: the unread reports of their own inpatient orders, on the page the bell
 * leads to. Nothing for everyone else.
 */
export function OwnInpatientReports() {
  const { answers } = useNotifications();
  const files = (answers.scanReports as Partial<ReportNotices> | undefined)?.ownFiles;
  if (!files || files.length === 0) {
    return null;
  }
  return (
    <Alert tone="info">
      <span className="block type-label-strong">{copy.inpatientTitle}</span>
      <ul className="stack-tight">
        {files.map((f) => (
          <li key={f.reportId}>
            <a
              href={radiologyReportFileHref(f.reportId)}
              target="_blank"
              rel="noopener"
              className="underline"
            >
              {fill(copy.inpatientLine, { name: f.name, ip: f.ipNumber })}
            </a>
          </li>
        ))}
      </ul>
    </Alert>
  );
}
