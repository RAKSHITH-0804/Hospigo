'use client';

import { useEffect, useRef, useState } from 'react';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { radiologyReportConfig } from '@/config/radiology-reports';
import { staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';
import { listReportVersions, listStudies, shareReport } from '@/lib/radiology/client';
import { radiologyErrorMessage } from '@/lib/radiology/errors';
import { printReportFile } from '@/lib/radiology/print-report';
import { replaceReport, uploadReport } from '@/lib/radiology/upload-client';
import {
  radiologyReportFileHref,
  type ReportVersion,
  type StudiesResponse,
  type StudyRow,
} from '@/lib/radiology/types';

const copy = staffCopy.radiology.reports;
const kinds = staffCopy.radiology.modalities;
const paging = staffCopy.pagination;

const TABS = { todo: 'DONE', done: 'REPORTED' } as const;
type Tab = keyof typeof TABS;

type Dialog =
  | { mode: 'upload'; row: StudyRow }
  | { mode: 'replace'; row: StudyRow }
  | { mode: 'versions'; row: StudyRow };

const megabytes = Math.round(radiologyReportConfig.maxBytes / (1024 * 1024));

/** A link that opens a report: a PDF opens in the browser, a Word file downloads (the route decides; no token in it). */
function ReportLink({ id, format, label }: { id: string; format: string; label?: string }) {
  return (
    <a
      className="text-primary underline-offset-4 hover:underline"
      href={radiologyReportFileHref(id)}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label ?? (format === 'PDF' ? copy.open : copy.download)}
    </a>
  );
}

/**
 * Radiology, Scan reports: the finished scans waiting for a report (To report) and the reported ones. The radiologist
 * uploads a Word (.docx) or PDF file, replaces it with a new version and a written reason, and sees every version. The
 * API reads the real file and decides every permission; this screen only keeps the file chooser and the messages tidy.
 */
export function RadiologyReports({
  initial,
  initialErrorCode,
  canUpload,
  canReplace,
  canRead,
  canShare = false,
}: {
  initial: StudiesResponse | null;
  initialErrorCode: string | null;
  canUpload: boolean;
  canReplace: boolean;
  canRead: boolean;
  /** radiology.report.share: tell the patient on WhatsApp that the report is ready. */
  canShare?: boolean;
}) {
  const [data, setData] = useState(initial);
  const [sending, setSending] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('todo');
  const [q, setQ] = useState('');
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
        void listStudies({ status: TABS[tab], q: q.trim(), page }).then((result) => {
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
  }, [tab, q, page, tick]);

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
    if (row.report.format !== 'PDF') {
      setFlash(copy.printWord);
      window.open(radiologyReportFileHref(row.report.id), '_blank', 'noopener,noreferrer');
      return;
    }
    const result = await printReportFile(row.report.id);
    if (!result.ok) setError(copy.printFailed);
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
          {s.report && canReplace ? (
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

      {dialog && dialog.mode !== 'versions' ? (
        <UploadDialog
          key={`${dialog.mode}-${dialog.row.id}`}
          row={dialog.row}
          replacing={dialog.mode === 'replace'}
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            setDialog(null);
            setFlash(message);
            setTick((n) => n + 1);
          }}
        />
      ) : null}
      {dialog && dialog.mode === 'versions' ? (
        <VersionsDialog row={dialog.row} canRead={canRead} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}

function UploadDialog({
  row,
  replacing,
  onClose,
  onSaved,
}: {
  row: StudyRow;
  replacing: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function save() {
    if (inFlight.current) {
      return;
    }
    if (!file) {
      setError(copy.noFile);
      return;
    }
    if (file.size > radiologyReportConfig.maxBytes) {
      setError(staffCopy.radiology.errors.reasons.TOO_BIG ?? copy.noFile);
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError(null);
    const result = replacing
      ? await replaceReport(row.id, file, reason)
      : await uploadReport(row.id, file);
    inFlight.current = false;
    setSaving(false);
    if (result.ok) {
      onSaved(replacing ? copy.replaced : copy.saved);
    } else {
      setError(radiologyErrorMessage(result));
    }
  }

  const reasonOk = !replacing || reason.trim().length >= 3;
  return (
    <Modal
      title={fill(replacing ? copy.replaceTitle : copy.uploadTitle, { name: row.patient.name })}
      onClose={onClose}
      form
    >
      <form
        className="section-stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="type-small text-muted-foreground">
          {row.name} · {row.patient.uhid}
        </p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <fieldset disabled={saving} className="section-stack">
          <InputField
            label={copy.fileLabel}
            hint={fill(copy.fileHint, { size: megabytes })}
            type="file"
            accept={radiologyReportConfig.accept}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setError(null);
            }}
          />
          {replacing ? (
            <InputField
              label={copy.reasonLabel}
              hint={copy.reasonHint}
              value={reason}
              maxLength={300}
              autoComplete="off"
              onChange={(event) => setReason(event.target.value)}
            />
          ) : null}
        </fieldset>
        <div className="cluster">
          <Button type="submit" className="touch-target" disabled={saving || !file || !reasonOk}>
            {saving ? copy.saving : replacing ? copy.saveReplace : copy.save}
          </Button>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
            {copy.cancel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function VersionsDialog({
  row,
  canRead,
  onClose,
}: {
  row: StudyRow;
  canRead: boolean;
  onClose: () => void;
}) {
  const [items, setItems] = useState<ReportVersion[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void listReportVersions(row.id).then((result) => {
      if (!live) {
        return;
      }
      if (result.ok) {
        setItems(result.data.items);
      } else {
        setFailed(true);
      }
    });
    return () => {
      live = false;
    };
  }, [row.id]);

  return (
    <Modal title={fill(copy.versionsTitle, { name: row.patient.name })} onClose={onClose}>
      <div className="section-stack">
        {failed ? <Alert tone="danger">{copy.versionsLoadError}</Alert> : null}
        {items && items.length === 0 ? (
          <p className="type-label text-muted-foreground">{copy.noVersions}</p>
        ) : null}
        <ul className="flex flex-col gap-[var(--space-3)]">
          {(items ?? []).map((v) => (
            <li key={v.id} className="flex flex-col gap-[var(--space-1)]">
              <p className="type-label-strong">
                {fill(copy.versionRow, {
                  version: v.version,
                  format: copy.formats[v.format] ?? v.format,
                  name: v.uploadedBy.name,
                })}{' '}
                <Badge variant={v.isCurrent ? 'success' : 'neutral'}>
                  {v.isCurrent ? copy.current : copy.older}
                </Badge>
              </p>
              <p className="type-small text-muted-foreground">
                {fill(copy.versionMeta, {
                  when: formatDateAndTime(v.createdAt),
                  size:
                    v.sizeBytes === null ? '' : `${Math.max(Math.round(v.sizeBytes / 1024), 1)} KB`,
                })}
              </p>
              {v.reason ? (
                <p className="type-small">{fill(copy.versionReason, { reason: v.reason })}</p>
              ) : null}
              {canRead ? <ReportLink id={v.id} format={v.format} /> : null}
            </li>
          ))}
        </ul>
        <div>
          <Button type="button" variant="outline" onClick={onClose}>
            {copy.close}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
