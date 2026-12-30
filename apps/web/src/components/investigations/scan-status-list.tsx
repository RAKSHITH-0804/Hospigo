'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ReportReviewButton } from '@/components/opd/report-review';
import { ReportLink } from '@/components/radiology/report-forms';
import { ErrorState } from '@/components/states/error-state';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { PageHeader } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { Panel } from '@/components/ui/panel';
import { PersonCell } from '@/components/ui/person-cell';
import { TokenChip } from '@/components/ui/token-chip';
import { SearchBox } from '@/components/ui/search-box';
import { staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';
import { listScanStatus } from '@/lib/radiology/client';
import { printReportCopy } from '@/lib/radiology/print-report';
import type { ScanStatusResponse, ScanStatusRow } from '@/lib/radiology/types';

const copy = staffCopy.investigations.status;
const paging = staffCopy.pagination;

/** The chips and the step codes each one asks the API for. */
const FILTERS = {
  all: '',
  waiting: 'BILLED',
  progress: 'IN_PROGRESS',
  done: 'DONE',
  reported: 'REPORTED',
} as const;
type Filter = keyof typeof FILTERS;

const STEP_VARIANT = {
  BILLED: 'neutral',
  IN_PROGRESS: 'info',
  DONE: 'success',
  REPORTED: 'success',
} as const;

/**
 * Investigations, Scan status: the reception's read-only list of every scan of the branch and where it stands (token,
 * patient, doctor, scan, step, whether the report reached the patient, times). There is no scan action here. A report can be
 * opened and a copy printed for the patient. The API checks every call again (radiology.status.read, plus the report code
 * for the report buttons).
 */
export function ScanStatusList({
  tabs,
  initial,
  initialErrorCode,
  canOpenReport,
  canRaiseReportReview = false,
}: {
  /** The sections of the page, drawn under its heading. */
  tabs?: ReactNode;
  initial: ScanStatusResponse | null;
  initialErrorCode: string | null;
  canOpenReport: boolean;
  /** Reception may start a Report review for a patient whose report is ready (opd.reportreview.create). */
  canRaiseReportReview?: boolean;
}) {
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [sort, setSort] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  );
  const [tick, setTick] = useState(0);
  const first = useRef(true);
  const doctors = useRef(initial?.doctors ?? []);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let live = true;
    const timer = setTimeout(
      () => {
        setLoading(true);
        setError(null);
        void listScanStatus({
          status: FILTERS[filter],
          q: q.trim(),
          doctorId,
          page,
          sort,
        }).then((result) => {
          if (!live) {
            return;
          }
          setLoading(false);
          if (result.ok) {
            setData(result.data);
            if (result.data.doctors.length > 0) {
              doctors.current = result.data.doctors;
            }
          } else {
            setError(errorMessageFor(result.code));
          }
        });
      },
      q ? staffScreenConfig.searchDebounceMs : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [filter, q, doctorId, sort, page, tick]);

  if (!data) {
    // the heading and the section tabs stay, so a failed load never traps the person on this section
    return (
      <div className="section-stack content-container-inner">
        <PageHeader title={copy.title} description={copy.description} />
        {tabs}
        <ErrorState message={error ?? copy.loadError} onRetry={() => setTick((n) => n + 1)} />
      </div>
    );
  }
  const totalPages = Math.max(Math.ceil(data.total / data.pageSize), 1);

  async function print(row: ScanStatusRow) {
    if (!row.report) return;
    setFlash(null);
    setError(null);
    const outcome = await printReportCopy(row.report);
    if (outcome === 'word') setFlash(copy.printWord);
    if (outcome === 'failed') setError(copy.printFailed);
  }

  /** Started, Done and Reported as highlighted labels, each with its time, one line each. */
  function times(r: ScanStatusRow) {
    const steps = [
      { key: 'started', at: r.startedAt, variant: 'info' },
      { key: 'done', at: r.doneAt, variant: 'success' },
      { key: 'reported', at: r.reportedAt, variant: 'success' },
    ] as const;
    return (
      <div className="scan-times">
        {steps.map((step) =>
          step.at ? (
            <span key={step.key} className="scan-times-line">
              <Badge variant={step.variant}>{copy.times[step.key]}</Badge>
              <span className="scan-times-time type-small text-muted-foreground">
                {formatDateAndTime(step.at)}
              </span>
            </span>
          ) : null,
        )}
      </div>
    );
  }

  const columns: DataTableColumn<ScanStatusRow>[] = [
    {
      id: 'date',
      header: copy.columns.date,
      nowrap: true,
      sortable: true,
      sortDirection: sort,
      sortAriaLabel: copy.sortDateLabel,
      onSort: () => {
        setSort((cur) => (cur === 'asc' ? 'desc' : 'asc'));
        setPage(1);
      },
      // a scan that came without a consultation has no token
      cell: (r) => (
        <div className="flex flex-col items-start gap-[var(--space-1)]">
          <span>{formatDateAndTime(r.billedAt)}</span>
          {r.token ? <TokenChip>{r.token}</TokenChip> : null}
        </div>
      ),
    },
    {
      id: 'patient',
      header: copy.columns.patient,
      cell: (r) => <PersonCell id={r.patient.id} name={r.patient.name} detail={r.patient.uhid} />,
    },
    {
      id: 'scan',
      header: copy.columns.scanDoctor,
      cell: (r) => (
        <div className="flex flex-col items-start">
          <span className="inline-flex flex-wrap items-center gap-[var(--space-1)]">
            {r.scan}
            {r.emergency ? (
              <Badge variant="danger">{staffCopy.investigations.scanOrder.emergency}</Badge>
            ) : null}
          </span>
          <span className="type-small text-muted-foreground">
            {r.doctorName ?? staffCopy.investigations.scanOrder.walkIn}
          </span>
        </div>
      ),
    },
    {
      id: 'status',
      header: copy.columns.statusSent,
      cell: (r) => (
        <div className="flex flex-col items-start gap-[var(--space-1)]">
          <Badge variant={STEP_VARIANT[r.status as keyof typeof STEP_VARIANT] ?? 'neutral'}>
            {copy.steps[r.status] ?? r.status}
          </Badge>
          {!r.delivery ? (
            <span className="type-small text-muted-foreground">{copy.noReport}</span>
          ) : r.delivery.sent ? (
            <span className="scan-sent type-small">
              {fill(copy.sent, { time: r.delivery.at ? formatDateAndTime(r.delivery.at) : '' })}
            </span>
          ) : (
            <span className="scan-sent type-small">
              {copy.notSent}
              {r.delivery.reason ? (
                <span className="text-muted-foreground">
                  {': '}
                  {copy.reasons[r.delivery.reason] ?? r.delivery.reason}
                </span>
              ) : null}
            </span>
          )}
        </div>
      ),
    },
    {
      id: 'times',
      header: copy.columns.times,
      hideOnPhone: true,
      cell: times,
    },
    {
      id: 'actions',
      header: copy.columns.actions,
      nowrap: true,
      cell: (r) =>
        (r.report && canOpenReport) || (r.status === 'REPORTED' && canRaiseReportReview) ? (
          <div className="scan-actions">
            <span className="scan-actions-slot">
              {r.report && canOpenReport ? (
                <ReportLink id={r.report.id} format={r.report.format} label={copy.openReport} />
              ) : null}
            </span>
            <span className="scan-actions-slot">
              {r.report && canOpenReport ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={fill(copy.printLabel, { name: r.patient.name })}
                  onClick={() => void print(r)}
                >
                  {copy.printCopy}
                </Button>
              ) : null}
            </span>
            <span className="scan-actions-slot">
              {r.status === 'REPORTED' && canRaiseReportReview ? (
                <ReportReviewButton size="sm" className="" presetQuery={r.patient.uhid} />
              ) : null}
            </span>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="section-stack content-container-inner" aria-busy={loading}>
      <PageHeader title={copy.title} description={copy.description} />
      {tabs}
      {flash ? (
        <p role="status" className="type-label text-foreground">
          {flash}
        </p>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Panel
        table
        title={copy.title}
        className="rad-list"
        action={
          <div className="rad-head-tools">
            <div className="rad-inline-select">
              <SelectField
                label={copy.doctorLabel}
                value={doctorId}
                onChange={(event) => {
                  setDoctorId(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">{copy.allDoctors}</option>
                {doctors.current.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </SelectField>
            </div>
            <SearchBox
              label={copy.searchLabel}
              placeholder={copy.searchPlaceholder}
              value={q}
              maxLength={60}
              onChange={(event) => {
                setQ(event.target.value);
                setPage(1);
              }}
            />
          </div>
        }
      >
        <FilterTabs
          label={copy.filtersLabel}
          items={(Object.keys(FILTERS) as Filter[]).map((value) => ({
            value,
            label: copy.filters[value],
          }))}
          value={filter}
          onChange={(value) => {
            setFilter(value as Filter);
            setPage(1);
          }}
        />
        {data.items.length === 0 ? (
          <EmptyState title={q || filter !== 'all' || doctorId ? copy.empty : copy.emptyAll} />
        ) : (
          <div className="scan-status-table">
            <DataTable
              columns={columns}
              rows={data.items}
              ariaLabel={copy.title}
              stackOnPhone
              stacksBelow="wide"
            />
          </div>
        )}
        <Pagination
          className="rad-pager"
          page={data.page}
          totalPages={totalPages}
          total={data.total}
          previousLabel={paging.previous}
          nextLabel={paging.next}
          pageOfLabel={paging.pageOf}
          totalLabel={paging.total}
          onPrevious={() => setPage((p) => Math.max(p - 1, 1))}
          onNext={() => setPage((p) => Math.min(p + 1, totalPages))}
        />
      </Panel>
    </div>
  );
}
