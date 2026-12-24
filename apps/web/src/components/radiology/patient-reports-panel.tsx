import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { EmptyState } from '@/components/states/empty-state';
import { Pager } from '@/components/opd/visit-lists';
import { ScanReportActions } from '@/components/radiology/scan-report-actions';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { formatDateOnly } from '@/lib/patients/format';
import type { PatientReportItem, PatientReportsTabData } from '@/lib/radiology/types';

const copy = staffCopy.radiology.patientReports;
const statusWords = staffCopy.radiology.studyStatus;
const formats = staffCopy.radiology.reports.formats;

/**
 * The patient's scans and their reports across all visits and reception orders of the branch (the Reports tab, newest
 * first). A server component: only the Open and Print buttons are client code. The API sends a doctor only what they may see.
 */
export function PatientReportsPanel({
  tab,
  hrefFor,
}: {
  tab: PatientReportsTabData;
  hrefFor: (page: number) => string;
}) {
  if (tab.status === 'error') {
    return (
      <div className="flex flex-col gap-[var(--space-2)]">
        <p className="type-label-strong">{copy.loadErrorTitle}</p>
        <Alert tone="danger">{tab.message}</Alert>
      </div>
    );
  }
  if (tab.status === 'noAccess') {
    return <EmptyState title={copy.noAccessTitle} description={copy.noAccessDescription} />;
  }
  if (tab.data.items.length === 0) {
    return <EmptyState title={copy.emptyTitle} description={copy.emptyDescription} />;
  }
  const columns: DataTableColumn<PatientReportItem>[] = [
    {
      id: 'scan',
      header: copy.columns.scan,
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-[var(--space-2)]">
          <span className="type-label-strong">{r.name}</span>
          {r.emergency ? <Badge variant="danger">{copy.emergency}</Badge> : null}
        </span>
      ),
    },
    {
      id: 'date',
      header: copy.columns.date,
      nowrap: true,
      cell: (r) => formatDateOnly((r.reportedAt ?? r.orderedAt).slice(0, 10)),
    },
    {
      id: 'doctor',
      header: copy.columns.doctor,
      cell: (r) => r.doctorName ?? copy.walkIn,
    },
    {
      id: 'status',
      header: copy.columns.status,
      cell: (r) => (
        <Badge variant={r.status === 'REPORTED' ? 'success' : 'neutral'}>
          {statusWords[r.status] ?? r.status}
        </Badge>
      ),
    },
    {
      id: 'report',
      header: copy.columns.report,
      cell: (r) =>
        r.report ? (
          <div className="flex flex-col items-start gap-[var(--space-1)]">
            <span className="type-small text-muted-foreground">
              {fill(copy.versionLine, {
                version: r.report.version,
                format: formats[r.report.format] ?? r.report.format,
              })}
            </span>
            <ScanReportActions report={r.report} scan={r.name} />
          </div>
        ) : (
          <span className="type-small text-muted-foreground">{copy.reportNotReady}</span>
        ),
    },
  ];
  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <DataTable columns={columns} rows={tab.data.items} ariaLabel={copy.ariaLabel} />
      <Pager hrefFor={hrefFor} data={tab.data} />
    </div>
  );
}
