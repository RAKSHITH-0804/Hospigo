'use client';

import { useCallback, useEffect, useState } from 'react';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { ipdGet } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import { IPD_ROUTE_BASE, type EarlierResultRow, type EarlierResultsView } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

/** The "Earlier results" tab of a patient file: tests and scans from before this admission, read only. */
export function EarlierResults({ admissionId }: { admissionId: string }) {
  const words = staffCopy.ipd.earlier;
  const [view, setView] = useState<EarlierResultsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    const result = await ipdGet<EarlierResultsView>(
      `admissions/${admissionId}/earlier-results?page=${page}`,
    );
    if (result.ok) {
      setView(result.data);
      setError(null);
    } else {
      setError(ipdErrorMessage(result));
    }
  }, [admissionId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!view) {
    return error ? <Alert tone="danger">{error}</Alert> : null;
  }

  function result(row: EarlierResultRow) {
    if (row.result !== 'REPORT' || !row.report) {
      return <span className="type-small">{words.results[row.result] ?? row.result}</span>;
    }
    return (
      <span className="cluster">
        <a
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
          href={`${IPD_ROUTE_BASE}/admissions/${admissionId}/earlier-results/${row.id}/report`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {words.openReport}
        </a>
        <span className="type-small text-muted-foreground">
          {fill(words.reportOf, { time: formatDateAndTime(row.report.at) })}
        </span>
        {row.report.replaced ? <Badge variant="warning">{words.replaced}</Badge> : null}
      </span>
    );
  }

  return (
    <div className="section-stack">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <IpdCard title={words.title} hint={fill(words.hint, { days: String(view.days) })}>
        {view.items.length === 0 ? (
          <p className="type-label text-muted-foreground">
            {view.cancelled ? words.cancelled : words.none}
          </p>
        ) : (
          <DataTable<EarlierResultRow>
            ariaLabel={words.title}
            stackOnPhone
            rows={view.items}
            columns={[
              {
                id: 'name',
                header: words.colName,
                cell: (r) => <span className="type-label">{r.name}</span>,
              },
              { id: 'group', header: words.colGroup, cell: (r) => words.groups[r.group] },
              {
                id: 'ordered',
                header: words.colOrdered,
                cell: (r) =>
                  [formatDateAndTime(r.orderedAt), r.doctorName].filter(Boolean).join(', '),
              },
              {
                id: 'from',
                header: words.colFrom,
                cell: (r) =>
                  r.fromIpNumber
                    ? fill(words.fromAdmission, { ip: r.fromIpNumber })
                    : words.fromOutpatient,
              },
              { id: 'result', header: words.colResult, cell: result },
            ]}
          />
        )}
        {view.more ? (
          <div>
            <Button type="button" variant="outline" onClick={() => setPage((n) => n + 1)}>
              {words.more}
            </Button>
          </div>
        ) : null}
      </IpdCard>
    </div>
  );
}
