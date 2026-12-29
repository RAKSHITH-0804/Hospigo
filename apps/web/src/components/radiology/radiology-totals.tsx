'use client';

import { Banknote, BedDouble, Check, FileText, ReceiptText, ScanLine, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField } from '@/components/ui/field';
import { FormActions } from '@/components/ui/form-blocks';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { DetailsList } from '@/components/ui/workspace';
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
      <Panel title={copy.rangeTitle}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void show({ from, to });
          }}
        >
          <div className="form-grid">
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
          </div>
          <FormActions footer>
            <a
              className={buttonVariants({ variant: 'outline' })}
              href={`${RADIOLOGY_ROUTES.summaryExport}?${query}`}
            >
              {copy.export}
            </a>
            <Button type="submit" disabled={loading}>
              {copy.show}
            </Button>
          </FormActions>
        </form>
      </Panel>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div aria-busy={loading || undefined} className="section-stack">
        <StatRow className="rad-totals-row">
          <StatCard label={copy.cards.scans} value={data.totals.scans} icon={<ScanLine />} />
          <StatCard
            label={copy.cards.billed}
            value={formatPaise(data.totals.billedPaise)}
            icon={<ReceiptText />}
            tone="green"
            money
          />
          <StatCard
            label={copy.cards.refunded}
            value={formatPaise(data.totals.refundedPaise)}
            icon={<Undo2 />}
            tone="rose"
            money
          />
          <StatCard
            label={copy.cards.net}
            value={formatPaise(data.totals.netPaise)}
            icon={<Banknote />}
            tone="green"
            money
          />
          <StatCard
            label={copy.cards.done}
            value={data.totals.done}
            icon={<Check />}
            tone="green"
          />
          <StatCard
            label={copy.cards.reported}
            value={data.totals.reported}
            icon={<FileText />}
            tone="green"
          />
          {data.inpatient ? (
            <>
              <StatCard
                label={copy.cards.inpatientScans}
                value={data.inpatient.scans}
                icon={<BedDouble />}
              />
              <StatCard
                label={copy.cards.inpatientDone}
                value={data.inpatient.done}
                icon={<Check />}
                tone="green"
              />
              {data.inpatient.chargedPaise === undefined ? null : (
                <StatCard
                  label={copy.cards.inpatientCharged}
                  value={formatPaise(data.inpatient.chargedPaise)}
                  icon={<Banknote />}
                  money
                />
              )}
            </>
          ) : null}
        </StatRow>
        {data.totals.scans === 0 ? (
          // inpatient scans are counted in the cards above: the range is not empty then
          data.inpatient ? null : (
            <p className="type-label text-muted-foreground">{copy.empty}</p>
          )
        ) : (
          <div className="rad-tables">
            <Panel table title={copy.kindsTitle}>
              <DataTable<KindRow>
                ariaLabel={copy.kindsTitle}
                columns={kindColumns}
                rows={data.byModality.map((r) => ({ ...r, id: r.modality }))}
              />
            </Panel>
            <Panel table title={copy.scansTitle}>
              <DataTable<ScanRow>
                ariaLabel={copy.scansTitle}
                columns={scanColumns}
                rows={data.topScans.map((r) => ({ ...r, id: r.code }))}
              />
            </Panel>
          </div>
        )}
        <div className="rad-panels">
          <Panel title={copy.turnaroundTitle}>
            <DetailsList
              rows={[
                {
                  label: copy.billedToDone,
                  value: duration(data.turnaround.billedToDoneMinutes),
                },
                {
                  label: copy.doneToReported,
                  value: duration(data.turnaround.doneToReportedMinutes),
                },
              ]}
            />
          </Panel>
          <Panel title={copy.waitingTitle}>
            <DetailsList
              rows={[
                { label: copy.toScan, value: data.waiting.toScan },
                { label: copy.inProgress, value: data.waiting.inProgress },
                { label: copy.toReport, value: data.waiting.toReport },
              ]}
            />
          </Panel>
          <Panel title={copy.stockTitle}>
            {data.lowStock.length === 0 ? (
              <p className="type-label text-muted-foreground">{copy.stockNone}</p>
            ) : (
              <ul className="rad-versions">
                {data.lowStock.map((item) => (
                  <li key={item.id}>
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
          </Panel>
        </div>
      </div>
    </div>
  );
}
