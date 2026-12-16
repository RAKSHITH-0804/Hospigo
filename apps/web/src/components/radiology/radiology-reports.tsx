'use client';

import { useEffect, useRef, useState } from 'react';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';
import { listStudies, shareReport } from '@/lib/radiology/client';
import { radiologyErrorMessage } from '@/lib/radiology/errors';
import { printReportCopy } from '@/lib/radiology/print-report';
import type { StudiesResponse, StudyRow } from '@/lib/radiology/types';
import { ReportLink, ReportTypedForm, ReportUploadForm, ReportVersionsList } from './report-forms';

const copy = staffCopy.radiology.reports;
const kinds = staffCopy.radiology.modalities;
const paging = staffCopy.pagination;

const TABS = { todo: 'DONE', done: 'REPORTED' } as const;
type Tab = keyof typeof TABS;

type Dialog =
  | { mode: 'upload'; row: StudyRow }
  | { mode: 'replace'; row: StudyRow }
  | { mode: 'typed'; row: StudyRow }
  | { mode: 'versions'; row: StudyRow };

/**
 * Radiology, Scan reports: the finished scans waiting for a report (To report) and the reported ones. The radiologist
 * types the report or uploads a Word (.docx) or PDF file; the technician uploads the file and new file versions; each change
 * is a new version with its reason. The API reads the real file and decides every permission; this screen only keeps the
 * file chooser and the messages tidy.
 */
export function RadiologyReports({
  initial,
  initialErrorCode,
  canUpload,
  canVersion,
  canType,
  canRead,
  canShare = false,
}: {
  initial: StudiesResponse | null;
  initialErrorCode: string | null;
  /** radiology.report.upload: the first report file. */
  canUpload: boolean;
  /** radiology.report.version: a new file version. */
  canVersion: boolean;
  /** radiology.report.replace: typing and editing the report text (the radiologist). */
  canType: boolean;
  canRead: boolean;
  /** radiology.report.share: tell the patient on WhatsApp that the report is ready. */
  canShare?: boolean;
}) {
  const [data, setData] = useState(initial);
  const [sending, setSending] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('todo');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  );
  const [tick, setTick] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const first = useRef(true);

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
        void listStudies({ status: TABS[tab], q: q.trim(), page, sort }).then((result) => {
          if (!live) {
            return;
          }
          setLoading(false);
          if (result.ok) {
            setData(result.data);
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
  }, [tab, q, page, sort, tick]);

  async function send(row: StudyRow) {
    if (!row.report) return;
    setSending(row.id);
    setFlash(null);
    setError(null);
    const result = await shareReport(row.report.id);
    setSending(null);
    if (result.ok) {
      setFlash(copy.sent);
    } else {
      setError(radiologyErrorMessage(result));
    }
  }

  async function print(row: StudyRow) {
    if (!row.report) return;
    setFlash(null);
    setError(null);
    const outcome = await printReportCopy(row.report);
    if (outcome === 'word') setFlash(copy.printWord);
    if (outcome === 'failed') setError(copy.printFailed);
  }

  if (!data) {
    return <ErrorState message={error ?? copy.loadError} onRetry={() => setTick((n) => n + 1)} />;
  }
  const totalPages = Math.max(Math.ceil(data.total / data.pageSize), 1);

  const columns: DataTableColumn<StudyRow>[] = [
    {
      id: 'patient',
      header: copy.columns.patient,
      cell: (s) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{s.patient.name}</span>
          <span className="type-small text-muted-foreground">{s.patient.uhid}</span>
        </div>
      ),
    },
    {
      id: 'scan',
      header: copy.columns.scan,
      cell: (s) => (
        <div className="flex flex-col">
          <span className="type-label">{s.name}</span>
          <span className="type-small text-muted-foreground">
            {s.modality ? (kinds[s.modality] ?? s.modality) : ''}
          </span>
        </div>
      ),
    },
    {
      id: 'done',
      header: copy.columns.done,
      hideOnPhone: true,
      nowrap: true,
      sortable: true,
      sortDirection: sort,
      sortAriaLabel: copy.sortDateLabel,
      onSort: () => {
        setSort((cur) => (cur === 'asc' ? 'desc' : 'asc'));
        setPage(1);
      },
      cell: (s) => formatDateAndTime(s.doneAt),
    },
    {
      id: 'report',
      header: copy.columns.report,
      cell: (s) =>
        s.report ? (
          <Badge variant="success">
            {fill(copy.versionLine, {
              version: s.report.version,
              format: copy.formats[s.report.format] ?? s.report.format,
            })}
          </Badge>
        ) : (
          <span className="type-small text-muted-foreground">{copy.noReport}</span>
        ),
    },
    {
      id: 'actions',
      header: copy.columns.actions,
      cell: (s) => (
        <div className="flex flex-wrap items-center gap-[var(--space-2)]">
          {s.status === 'DONE' && canUpload ? (
            <Button
              type="button"
              className="touch-target"
              aria-label={fill(copy.uploadLabel, { name: s.patient.name })}
              onClick={() => setDialog({ mode: 'upload', row: s })}
            >
              {copy.upload}
            </Button>
          ) : null}
          {s.status === 'DONE' && canType ? (
            <Button
              type="button"
              variant={canUpload ? 'outline' : 'default'}
              className="touch-target"
              aria-label={fill(copy.typeLabel, { name: s.patient.name })}
              onClick={() => setDialog({ mode: 'typed', row: s })}
            >
              {copy.type}
            </Button>
          ) : null}
          {s.report && canRead ? <ReportLink id={s.report.id} format={s.report.format} /> : null}
          {s.report && canRead ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={fill(copy.printLabel, { name: s.patient.name })}
              onClick={() => void print(s)}
            >
              {copy.print}
            </Button>
          ) : null}
          {s.report && canShare ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sending === s.id}
              aria-label={fill(copy.sendLabel, { name: s.patient.name })}
              onClick={() => void send(s)}
            >
              {sending === s.id ? copy.sending : copy.send}
            </Button>
          ) : null}
          {s.report && (canRead || canUpload) ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={fill(copy.versionsLabel, { name: s.patient.name })}
              onClick={() => setDialog({ mode: 'versions', row: s })}
            >
              {copy.versions}
            </Button>
          ) : null}
          {s.report && canVersion ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={fill(copy.replaceLabel, { name: s.patient.name })}
              onClick={() => setDialog({ mode: 'replace', row: s })}
            >
              {copy.replace}
            </Button>
          ) : null}
          {s.report && canType ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={fill(copy.editTypedLabel, { name: s.patient.name })}
              onClick={() => setDialog({ mode: 'typed', row: s })}
            >
              {s.report.format === 'TYPED' ? copy.editTyped : copy.typeNewVersion}
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} description={copy.description} />
      <div className="cluster-end">
        <FilterTabs
          label={copy.tabsLabel}
          items={[
            { value: 'todo', label: copy.tabs.todo },
            { value: 'done', label: copy.tabs.done },
          ]}
          value={tab}
          onChange={(value) => {
            setTab(value as Tab);
            setPage(1);
          }}
        />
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
      {flash && !dialog ? (
        <p role="status" className="type-label text-foreground">
          {flash}
        </p>
      ) : null}
      {error ? (
        <Alert tone="danger">
          {error}{' '}
          <Button type="button" variant="outline" size="sm" onClick={() => setTick((n) => n + 1)}>
            {copy.retry}
          </Button>
        </Alert>
      ) : null}
      {data.items.length === 0 ? (
        <p className="type-label text-muted-foreground">
          {q ? copy.empty : tab === 'todo' ? copy.emptyTodo : copy.empty}
        </p>
      ) : (
        <div aria-busy={loading || undefined}>
          <DataTable<StudyRow>
            ariaLabel={copy.title}
            columns={columns}
            rows={data.items}
            stackOnPhone
          />
        </div>
      )}
      <Pagination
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

      {dialog ? (
        <ReportDialog
          key={`${dialog.mode}-${dialog.row.id}`}
          dialog={dialog}
          canRead={canRead}
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            setDialog(null);
            setFlash(message);
            setTick((n) => n + 1);
          }}
        />
      ) : null}
    </div>
  );
}

/** The dialog of one report action: a file upload, a typed report, or the list of versions. */
function ReportDialog({
  dialog,
  canRead,
  onClose,
  onSaved,
}: {
  dialog: Dialog;
  canRead: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { row } = dialog;
  const title =
    dialog.mode === 'upload'
      ? copy.uploadTitle
      : dialog.mode === 'replace'
        ? copy.replaceTitle
        : dialog.mode === 'typed'
          ? row.report
            ? copy.editTypedTitle
            : copy.typeTitle
          : copy.versionsTitle;
  return (
    <Modal
      title={fill(title, { name: row.patient.name })}
      onClose={onClose}
      form={dialog.mode !== 'versions'}
    >
      <div className="section-stack">
        {dialog.mode !== 'versions' ? (
          <p className="type-small text-muted-foreground">
            {row.name} · {row.patient.uhid}
          </p>
        ) : null}
        {dialog.mode === 'upload' || dialog.mode === 'replace' ? (
          <ReportUploadForm
            studyId={row.id}
            replacing={dialog.mode === 'replace'}
            onSaved={onSaved}
            onCancel={onClose}
          />
        ) : null}
        {dialog.mode === 'typed' ? (
          <ReportTypedForm
            studyId={row.id}
            editing={row.report !== null}
            currentReportId={row.report?.id ?? null}
            currentIsTyped={row.report?.format === 'TYPED'}
            onSaved={onSaved}
            onCancel={onClose}
          />
        ) : null}
        {dialog.mode === 'versions' ? (
          <>
            <ReportVersionsList studyId={row.id} canRead={canRead} />
            <div>
              <Button type="button" variant="outline" onClick={onClose}>
                {copy.close}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
