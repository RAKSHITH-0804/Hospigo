'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { importScreenConfig } from '@/config/imports';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';
import {
  approveOpeningImport,
  getOpeningImport,
  listOpeningImports,
  openingErrorsHref,
  undoOpeningImport,
  uploadOpeningImport,
} from '@/lib/pharmacy/opening-client';
import {
  PHARMACY_OPENING_ROUTES,
  type OpeningDetail,
  type OpeningImport,
  type OpeningRow,
  type OpeningStatus,
} from '@/lib/pharmacy/opening-types';

const copy = staffCopy.pharmacy.opening;
const VARIANT: Record<OpeningStatus, BadgeVariant> = {
  PREVIEW: 'info',
  POSTED: 'success',
  UNDONE: 'neutral',
};

/** The calm sentence for a refused request (never upstream text). */
function openingErrorMessage(error: PatientsApiError): string {
  if (error.code === 'IMPORT_FILE_INVALID' || error.code === 'PHARMACY_INVALID') {
    return (error.reason ? copy.fileReasons[error.reason] : undefined) ?? copy.fallback;
  }
  if (error.code === 'PHARMACY_CONFLICT') {
    return (error.reason ? copy.conflicts[error.reason] : undefined) ?? copy.fallback;
  }
  return errorMessageFor(error.code);
}

const yearText = (period: number | null): string =>
  period === null
    ? staffCopy.pharmacy.stock.none
    : copy.yearLabel
        .replace('{year}', String(period))
        .replace('{next}', String((period + 1) % 100).padStart(2, '0'));

type Flash = { tone: 'success' | 'danger'; text: string } | null;

/**
 * Pharmacy, Opening stock: upload the Excel file, read the preview, approve (post) or undo as a whole.
 * Uploading needs pharmacy.stock.receive; approving and undoing need pharmacy.stock.import. The API decides
 * every permission and every number; this panel only asks and shows.
 */
export function OpeningStockPanel({ canPost }: { canPost: boolean }) {
  const [list, setList] = useState<OpeningImport[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [detail, setDetail] = useState<OpeningDetail | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState<'upload' | 'approve' | 'undo' | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    const result = await listOpeningImports();
    if (!alive.current) return;
    if (result.ok) {
      setList(result.data.items);
      setLoadError(null);
    } else {
      setLoadError(openingErrorMessage(result));
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  async function open(id: string) {
    const result = await getOpeningImport(id);
    if (!alive.current) return;
    if (result.ok) setDetail(result.data);
    else setFlash({ tone: 'danger', text: openingErrorMessage(result) });
  }

  async function onUpload() {
    if (!file) {
      setFlash({ tone: 'danger', text: copy.noFile });
      return;
    }
    setBusy('upload');
    setFlash(null);
    const result = await uploadOpeningImport(file);
    if (!alive.current) return;
    setBusy(null);
    if (!result.ok) {
      setFlash({ tone: 'danger', text: openingErrorMessage(result) });
      return;
    }
    setFile(null);
    setFileKey((n) => n + 1);
    await Promise.all([open(result.data.id), load()]);
  }

  async function onApprove() {
    if (!detail) return;
    setBusy('approve');
    setFlash(null);
    const result = await approveOpeningImport(detail.id);
    if (!alive.current) return;
    setBusy(null);
    if (!result.ok) {
      setFlash({ tone: 'danger', text: openingErrorMessage(result) });
      return;
    }
    setFlash({ tone: 'success', text: copy.posted.title });
    await Promise.all([open(detail.id), load()]);
  }

  async function onUndo() {
    if (!detail) return;
    setConfirmUndo(false);
    setBusy('undo');
    setFlash(null);
    const result = await undoOpeningImport(detail.id);
    if (!alive.current) return;
    setBusy(null);
    if (!result.ok) {
      setFlash({ tone: 'danger', text: openingErrorMessage(result) });
      return;
    }
    setFlash({ tone: 'success', text: copy.undone.title });
    await Promise.all([open(detail.id), load()]);
  }

  const none = staffCopy.pharmacy.stock.none;
  const columns: DataTableColumn<OpeningImport>[] = [
    { id: 'file', header: copy.columns.file, cell: (r) => r.fileName },
    {
      id: 'when',
      header: copy.columns.when,
      cell: (r) => formatDateTime(r.createdAt),
      hideOnPhone: true,
    },
    { id: 'rows', header: copy.columns.rows, cell: (r) => r.totalRows, nowrap: true },
    {
      id: 'problems',
      header: copy.columns.problems,
      cell: (r) => r.errorRows,
      nowrap: true,
      hideOnPhone: true,
    },
    {
      id: 'value',
      header: copy.columns.value,
      cell: (r) => formatPaise(r.totalPaise),
      nowrap: true,
      hideOnPhone: true,
    },
    {
      id: 'period',
      header: copy.columns.period,
      cell: (r) => yearText(r.period),
      nowrap: true,
      hideOnPhone: true,
    },
    {
      id: 'status',
      header: copy.columns.status,
      cell: (r) => <Badge variant={VARIANT[r.status]}>{copy.status[r.status]}</Badge>,
    },
  ];
  const rowColumns: DataTableColumn<OpeningRow & { id: string }>[] = [
    { id: 'row', header: copy.columns.row, cell: (r) => r.rowNumber, nowrap: true },
    { id: 'medicine', header: copy.columns.medicine, cell: (r) => r.raw.code || none },
    {
      id: 'batch',
      header: copy.columns.batch,
      cell: (r) => r.raw.batch || none,
      hideOnPhone: true,
    },
    {
      id: 'problem',
      header: copy.columns.problem,
      cell: (r) => copy.rowProblems[r.errorCode ?? ''] ?? copy.fallback,
    },
  ];

  const canApprove =
    detail !== null &&
    detail.status === 'PREVIEW' &&
    detail.errorRows === 0 &&
    !detail.postedForPeriod &&
    canPost;
  const previewTitle = detail ? copy.preview.title.replace('{file}', detail.fileName) : '';

  return (
    <div className="section-stack">
      <section className="pd-card" aria-labelledby="os-how-title" data-testid="os-how">
        <h2 id="os-how-title" className="type-section-title">
          {copy.howTitle}
        </h2>
        <ol className="pd-steps">
          {copy.steps.map((step, index) => (
            <li key={step.title} className="pd-step">
              <span className="pd-step-mark" aria-hidden="true">
                {index + 1}
              </span>
              <span className="pd-step-text">
                <span className="type-label-strong">{step.title}</span>
                <br />
                <span className="type-small text-muted-foreground">{step.text}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>
      <div className="cluster-end">
        <a
          className={buttonVariants({ variant: 'outline' })}
          href={PHARMACY_OPENING_ROUTES.template}
        >
          {copy.template}
        </a>
        <label className="field-label">
          {copy.uploadLabel}
          <input
            key={fileKey}
            type="file"
            className="field-input"
            accept={importScreenConfig.accept}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
        <Button type="button" onClick={() => void onUpload()} disabled={busy !== null}>
          {busy === 'upload' ? copy.uploading : copy.upload}
        </Button>
      </div>
      <p className="type-small text-muted-foreground" data-testid="os-before">
        <strong>{copy.beforeYouStart}</strong>{' '}
        {copy.beforeText.split(/(\{medicines\}|\{suppliers\})/).map((part, i) =>
          part === '{medicines}' ? (
            <Link
              key={i}
              href={pharmacyTabHref('medicines')}
              className="text-primary underline underline-offset-4"
            >
              {copy.medicinesLink}
            </Link>
          ) : part === '{suppliers}' ? (
            <Link
              key={i}
              href={pharmacyTabHref('suppliers')}
              className="text-primary underline underline-offset-4"
            >
              {copy.suppliersLink}
            </Link>
          ) : (
            part
          ),
        )}
      </p>
      {flash ? <Alert tone={flash.tone}>{flash.text}</Alert> : null}

      {detail ? (
        <section className="section-stack" aria-label={previewTitle}>
          <div className="cluster">
            <h3 className="type-section-title">{previewTitle}</h3>
            <Badge variant={VARIANT[detail.status]}>{copy.status[detail.status]}</Badge>
            <span className="type-small text-muted-foreground">
              {copy.preview.summary
                .replace('{ok}', String(detail.okRows))
                .replace('{total}', String(detail.totalRows))}{' '}
              {formatPaise(detail.totalPaise)}
            </span>
          </div>
          {detail.status === 'PREVIEW' ? (
            detail.errorRows > 0 ? (
              <Alert tone="warning">
                {copy.preview.problems.replace('{n}', String(detail.errorRows))}
              </Alert>
            ) : detail.postedForPeriod ? (
              <Alert tone="warning">{copy.preview.alreadyPosted}</Alert>
            ) : (
              <Alert tone="info">{copy.preview.clean}</Alert>
            )
          ) : detail.status === 'POSTED' ? (
            <Alert tone="success" title={copy.posted.title}>
              {copy.posted.text}
            </Alert>
          ) : (
            <Alert tone="info" title={copy.undone.title}>
              {copy.undone.text}
            </Alert>
          )}
          {detail.errorRows > 0 && detail.rows.items.length > 0 ? (
            <>
              <DataTable
                columns={rowColumns}
                rows={detail.rows.items.map((r) => ({ ...r, id: String(r.rowNumber) }))}
                ariaLabel={copy.preview.problems.replace('{n}', String(detail.errorRows))}
                stackOnPhone
              />
              {detail.rows.total > detail.rows.items.length ? (
                <p className="type-small text-muted-foreground">
                  {copy.preview.firstRows.replace('{n}', String(detail.rows.items.length))}
                </p>
              ) : null}
              <a
                className="type-label text-primary underline-offset-4 hover:underline"
                href={openingErrorsHref(detail.id)}
              >
                {copy.preview.downloadErrors}
              </a>
            </>
          ) : null}
          <div className="cluster">
            {canApprove ? (
              <Button type="button" onClick={() => void onApprove()} disabled={busy !== null}>
                {busy === 'approve' ? copy.preview.approving : copy.preview.approve}
              </Button>
            ) : null}
            {detail.status === 'POSTED' && canPost ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmUndo(true)}
                disabled={busy !== null}
              >
                {busy === 'undo' ? copy.posted.undoing : copy.posted.undo}
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={() => setDetail(null)}>
              {copy.preview.close}
            </Button>
          </div>
        </section>
      ) : null}

      <h3 className="type-section-title">{copy.pastTitle}</h3>
      {loadError ? (
        <ErrorState message={copy.loadError} onRetry={() => void load()} />
      ) : list === null ? (
        <p className="type-small text-muted-foreground">{copy.loading}</p>
      ) : list.length === 0 ? (
        <p className="type-small text-muted-foreground">{copy.pastEmpty}</p>
      ) : (
        <DataTable
          columns={columns}
          rows={list}
          ariaLabel={copy.pastTitle}
          selectedId={detail?.id}
          onRowSelect={(id) => void open(id)}
          stackOnPhone
        />
      )}
      {confirmUndo ? (
        <ConfirmDialog
          title={copy.posted.undo}
          destructive
          confirmLabel={copy.posted.undo}
          onConfirm={() => void onUndo()}
          onCancel={() => setConfirmUndo(false)}
        >
          {copy.posted.confirmUndo}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
