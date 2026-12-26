'use client';

import { useState } from 'react';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField } from '@/components/ui/field';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { loadSummary } from '@/lib/radiology/client';
import { radiologyErrorMessage } from '@/lib/radiology/errors';
import { RADIOLOGY_ROUTES, type SummaryResponse } from '@/lib/radiology/types';

const copy = staffCopy.radiology.totals;
const kinds = staffCopy.radiology.modalities;
const stockKinds = staffCopy.radiology.consumableKinds;

type KindRow = SummaryResponse['byModality'][number] & { id: string };
type ScanRow = SummaryResponse['topScans'][number] & { id: string };

function duration(minutes: number | null): string {
  if (minutes === null) return copy.noData;
  if (minutes < 60) return fill(copy.minutes, { minutes });
  return fill(copy.hours, { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

/**
 * Radiology totals (admin only: the API refuses everyone without radiology.reports.read, and the page is not reachable
 * from the menu of anyone else). A range of days, real numbers from the bills and the scans, and the Excel file.
 */
export function RadiologyTotals({
  initial,
  initialError,
}: {
  initial: SummaryResponse | null;
  initialError: string | null;
}) {
  const [data, setData] = useState(initial);
  const [from, setFrom] = useState(initial?.range.from ?? '');
  const [to, setTo] = useState(initial?.range.to ?? '');
  const [error, setError] = useState<string | null>(
    initial ? null : (initialError ?? copy.loadError),
  );
  const [loading, setLoading] = useState(false);

  async function show(range: { from: string; to: string }) {
    setLoading(true);
    setError(null);
    const result = await loadSummary(range);
    setLoading(false);
    if (result.ok) {
      setData(result.data);
    } else {
      setError(result.status === 400 ? radiologyErrorMessage(result) : copy.loadError);
    }
  }

  if (!data) {
    return <ErrorState message={error ?? copy.loadError} onRetry={() => void show({ from, to })} />;
  }

  const kindColumns: DataTableColumn<KindRow>[] = [
    { id: 'kind', header: copy.columns.kind, cell: (r) => kinds[r.modality] ?? r.modality },
    { id: 'scans', header: copy.columns.scans, cell: (r) => r.scans },
    { id: 'billed', header: copy.columns.billed, cell: (r) => formatPaise(r.billedPaise) },
  ];
  const scanColumns: DataTableColumn<ScanRow>[] = [
    {
      id: 'scan',
      header: copy.columns.scan,
      cell: (r) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{r.name}</span>
          <span className="type-small text-muted-foreground">{r.code}</span>
        </div>
      ),
    },
    { id: 'scans', header: copy.columns.scans, cell: (r) => r.scans },
    { id: 'billed', header: copy.columns.billed, cell: (r) => formatPaise(r.billedPaise) },
  ];
  const query = new URLSearchParams({ from: data.range.from, to: data.range.to }).toString();

  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} description={copy.description} />
      <form
        className="cluster-end"
        onSubmit={(event) => {
          event.preventDefault();
          void show({ from, to });
        }}
      >
        <InputField
          label={copy.fromLabel}
          type="date"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
          required
        />
        <InputField
          label={copy.toLabel}
          type="date"
          value={to}
          onChange={(event) => setTo(event.target.value)}
          required
        />
        <Button type="submit" disabled={loading}>
          {copy.show}
        </Button>
        <a
          className={buttonVariants({ variant: 'outline' })}
          href={`${RADIOLOGY_ROUTES.summaryExport}?${query}`}
        >
          {copy.export}
        </a>
      </form>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div aria-busy={loading || undefined} className="section-stack">
        <div className="stat-grid stat-grid-row radiology-totals-grid">
          <StatCard label={copy.cards.scans} value={data.totals.scans} />
          <StatCard label={copy.cards.billed} value={formatPaise(data.totals.billedPaise)} />
          <StatCard label={copy.cards.refunded} value={formatPaise(data.totals.refundedPaise)} />
          <StatCard label={copy.cards.net} value={formatPaise(data.totals.netPaise)} />
          <StatCard label={copy.cards.done} value={data.totals.done} />
          <StatCard label={copy.cards.reported} value={data.totals.reported} />
          {data.inpatient ? (
            <>
              <StatCard label={copy.cards.inpatientScans} value={data.inpatient.scans} />
              <StatCard label={copy.cards.inpatientDone} value={data.inpatient.done} />
              {data.inpatient.chargedPaise === undefined ? null : (
                <StatCard
                  label={copy.cards.inpatientCharged}
                  value={formatPaise(data.inpatient.chargedPaise)}
                />
              )}
            </>
          ) : null}
        </div>
        {data.totals.scans === 0 ? (
          // inpatient scans are counted in the cards above: the range is not empty then
          data.inpatient ? null : (
            <p className="type-label text-muted-foreground">{copy.empty}</p>
          )
        ) : (
          <div className="settings-columns">
            <Card>
              <CardHeader>
                <CardTitle>{copy.kindsTitle}</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable<KindRow>
                  ariaLabel={copy.kindsTitle}
                  columns={kindColumns}
                  rows={data.byModality.map((r) => ({ ...r, id: r.modality }))}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{copy.scansTitle}</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable<ScanRow>
                  ariaLabel={copy.scansTitle}
                  columns={scanColumns}
                  rows={data.topScans.map((r) => ({ ...r, id: r.code }))}
                />
              </CardContent>
            </Card>
          </div>
        )}
        <div className="settings-columns">
          <Card>
            <CardHeader>
              <CardTitle>{copy.turnaroundTitle}</CardTitle>
            </CardHeader>
            <CardContent className="section-stack">
              <div className="stat-grid">
                <StatCard
                  label={copy.billedToDone}
                  value={duration(data.turnaround.billedToDoneMinutes)}
                  className={
                    data.turnaround.billedToDoneMinutes === null ? 'kit-stat-note' : undefined
                  }
                />
                <StatCard
                  label={copy.doneToReported}
                  value={duration(data.turnaround.doneToReportedMinutes)}
                  className={
                    data.turnaround.doneToReportedMinutes === null ? 'kit-stat-note' : undefined
                  }
                />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{copy.waitingTitle}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="stat-grid stat-grid-row radiology-waiting">
                <StatCard label={copy.toScan} value={data.waiting.toScan} />
                <StatCard label={copy.inProgress} value={data.waiting.inProgress} />
                <StatCard label={copy.toReport} value={data.waiting.toReport} />
              </div>
            </CardContent>
          </Card>
          <Card className="settings-card-wide">
            <CardHeader>
              <CardTitle>{copy.stockTitle}</CardTitle>
            </CardHeader>
            <CardContent className="section-stack">
              {data.lowStock.length === 0 ? (
                <p className="type-label text-muted-foreground">{copy.stockNone}</p>
              ) : (
                <ul className="section-stack">
                  {data.lowStock.map((item) => (
                    <li key={item.id} className="flex flex-col">
                      <span className="type-label-strong">
                        {item.name}{' '}
                        <Badge variant="warning">{stockKinds[item.kind] ?? item.kind}</Badge>
                      </span>
                      <span className="type-small text-muted-foreground">
                        {fill(copy.stockLine, {
                          onHand: item.onHand,
                          unit: item.unit,
                          level: item.lowStockLevel,
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
