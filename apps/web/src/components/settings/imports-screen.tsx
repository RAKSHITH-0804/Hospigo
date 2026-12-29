'use client';

import { Alert } from '@/components/ui/alert';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SettingBlock } from '@/components/settings/setting-block';
import { BlockDescription } from '@/components/settings/page-title';
import { Panel } from '@/components/ui/panel';
import { StaffCredentialsPanel } from '@/components/settings/staff-credentials-panel';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { SelectField } from '@/components/ui/field';
import { Pagination } from '@/components/ui/pagination';
import { importScreenConfig, importValueColumns } from '@/config/imports';
import { staffCopy } from '@/config/staff-copy';
import {
  getImport,
  importAction,
  importRows,
  listImports,
  templateHref,
  uploadImport,
} from '@/lib/imports/client';
import { batchProblemText, importErrorMessage } from '@/lib/imports/errors';
import {
  IMPORT_HQ_ONLY_TYPES,
  IMPORT_PHARMACY_ONLY_TYPES,
  IMPORT_RADIOLOGY_ONLY_TYPES,
  IMPORT_PRICE_TYPES,
  IMPORT_TYPES,
  type ImportAction,
  type ImportBatch,
  type ImportListResponse,
  type ImportRow,
  type ImportRowsResponse,
  type ImportType,
} from '@/lib/imports/types';
import { errorMessageFor } from '@/lib/patients/client';
import { formatDateOnly } from '@/lib/patients/format';

const copy = staffCopy.imports;
const paging = staffCopy.pagination;

type StateKey = keyof typeof copy.states;
type Flash = { kind: 'ok' | 'error'; text: string } | null;
type RowView = 'EXCEPTION' | 'VALID' | 'POSTED';

/** The one sentence that says where a batch is (the API keeps the status; this only words it). */
export function stateOf(batch: ImportBatch): { key: StateKey; variant: BadgeVariant } {
  if (batch.status === 'FAILED') {
    return batch.runStatus === 'CANCELLED'
      ? { key: 'cancelled', variant: 'neutral' }
      : { key: 'failed', variant: 'danger' };
  }
  if (batch.status === 'POSTED') {
    return { key: 'saved', variant: 'success' };
  }
  if (batch.status === 'APPROVED') {
    if (batch.runStatus === 'POSTING') {
      return { key: batch.runStale ? 'slow' : 'saving', variant: 'info' };
    }
    return batch.runStatus === 'POST_FAILED'
      ? { key: 'saveFailed', variant: 'danger' }
      : { key: 'approved', variant: 'warning' };
  }
  if (batch.status === 'PREVIEWED') {
    return { key: 'checked', variant: 'warning' };
  }
  return { key: batch.runStale ? 'slow' : 'reading', variant: 'info' };
}

const isRunning = (b: ImportBatch): boolean =>
  !b.runStale && (b.runStatus === 'PREVIEWING' || b.runStatus === 'POSTING');

type RowTable = ImportRow & { id: string };

/**
 * Settings, OPD, Upload lists: upload an Excel file of tests (with prices), doctor fees or medicines,
 * see what it would do (nothing is saved at that point), approve, and save. The API reads the file in
 * the background; this screen asks for the status until it is ready. The API decides every rule.
 */
export function ImportsScreen({
  initial,
  initialErrorCode,
  allowPrices,
  onlyTypes,
  base,
  hideForm = false,
  external = null,
  openingStockHref,
}: {
  initial: ImportListResponse | null;
  initialErrorCode: string | null;
  allowPrices: boolean;
  /** Offer only these lists (the Pharmacy page offers medicines and nothing else). */
  onlyTypes?: readonly ImportType[];
  /** Where the upload routes live (an Indigo person uploads for one hospital from its HQ page); the hospital's own by default. */
  base?: string;
  /** The page has its own list rows with Download sample and Upload buttons (the HQ page): no form here. */
  hideForm?: boolean;
  /** A file chosen outside this screen (a row of the HQ checklist): uploaded at once as that list. */
  external?: { type: ImportType; file: File; nonce: number } | null;
  /** Where Opening stock is loaded (it is not an upload list): a one-line pointer under the form. */
  openingStockHref?: string;
}) {
  const types = IMPORT_TYPES.filter(
    (t) =>
      (allowPrices || !IMPORT_PRICE_TYPES.includes(t)) &&
      (onlyTypes
        ? onlyTypes.includes(t)
        : !IMPORT_PHARMACY_ONLY_TYPES.includes(t) &&
          !IMPORT_RADIOLOGY_ONLY_TYPES.includes(t) &&
          !IMPORT_HQ_ONLY_TYPES.includes(t)),
  );
  // the hospital's own routes, or (an Indigo person) one hospital's routes on its HQ page
  const calls = useMemo(
    () =>
      base
        ? {
            list: (page: number, size: number) => listImports(page, size, base),
            one: (id: string) => getImport(id, base),
            rows: (id: string, view: RowView, page: number, size: number) =>
              importRows(id, view, page, size, base),
            action: (id: string, action: ImportAction) => importAction(id, action, base),
            upload: (t: ImportType, f: File) => uploadImport(t, f, base),
            template: (t: ImportType) => templateHref(t, base),
          }
        : {
            list: listImports,
            one: getImport,
            rows: importRows,
            action: importAction,
            upload: uploadImport,
            template: (t: ImportType) => templateHref(t),
          },
    [base],
  );
  const [type, setType] = useState<ImportType>(types[0] ?? 'MEDICINES');
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [flash, setFlash] = useState<Flash>(null);
  const [current, setCurrent] = useState<ImportBatch | null>(null);
  const [rowView, setRowView] = useState<RowView>('EXCEPTION');
  const [rows, setRows] = useState<ImportRowsResponse | null>(null);
  const [rowPage, setRowPage] = useState(1);
  const [history, setHistory] = useState(initial);
  const [historyPage, setHistoryPage] = useState(1);
  const [working, setWorking] = useState<ImportAction | null>(null);
  const busy = useRef(false);
  const firstHistory = useRef(true);
  const batchRef = useRef<HTMLElement>(null);
  const scrollToBatch = useRef(false);

  const refreshHistory = useCallback(
    async (page: number) => {
      const result = await calls.list(page, importScreenConfig.historyPageSize);
      if (result.ok) {
        setHistory(result.data);
      }
    },
    [base],
  );

  // The history pages.
  useEffect(() => {
    if (firstHistory.current) {
      firstHistory.current = false;
      return;
    }
    void refreshHistory(historyPage);
  }, [historyPage, refreshHistory]);

  // While the API reads or saves the file in the background, ask for the status.
  const currentId = current?.id ?? null;
  const running = current ? isRunning(current) : false;
  useEffect(() => {
    if (!currentId || !running) {
      return;
    }
    const timer = setTimeout(async () => {
      const result = await calls.one(currentId);
      if (result.ok) {
        setCurrent(result.data);
        if (!isRunning(result.data)) {
          // The check is finished: show the problems first when there are some.
          setRowView(result.data.exceptionRows > 0 ? 'EXCEPTION' : 'VALID');
          setRowPage(1);
          void refreshHistory(historyPage);
        }
      }
    }, importScreenConfig.pollMs);
    return () => clearTimeout(timer);
  }, [currentId, running, current, historyPage, refreshHistory]);

  // The rows of the batch that is open (problems first when there are some).
  const status = current?.status ?? null;
  const settled = current !== null && !running;
  const exceptionRows = current?.exceptionRows ?? 0;
  // A saved batch shows the rows that were saved; a batch not yet saved shows the rows that can be saved.
  const primaryView: RowView = status === 'POSTED' ? 'POSTED' : 'VALID';
  const view: RowView = rowView === 'EXCEPTION' ? 'EXCEPTION' : primaryView;
  useEffect(() => {
    if (
      !currentId ||
      !settled ||
      (status !== 'PREVIEWED' && status !== 'APPROVED' && status !== 'POSTED')
    ) {
      setRows(null);
      return;
    }
    let live = true;
    void calls.rows(currentId, view, rowPage, importScreenConfig.rowsPageSize).then((result) => {
      if (live && result.ok) {
        setRows(result.data);
      }
    });
    return () => {
      live = false;
    };
  }, [currentId, settled, status, view, rowPage, exceptionRows]);

  // Pressing Open on an earlier upload brings the opened batch into view (it sits above the list).
  useEffect(() => {
    if (scrollToBatch.current && currentId) {
      scrollToBatch.current = false;
      batchRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
  }, [currentId]);

  function open(batch: ImportBatch, fromHistory = false) {
    scrollToBatch.current = fromHistory;
    setCurrent(batch);
    setRowView(batch.exceptionRows > 0 ? 'EXCEPTION' : 'VALID');
    setRowPage(1);
    setRows(null);
    setFlash(null);
  }

  async function doUpload(listType: ImportType, chosen: File | null) {
    if (busy.current) {
      return;
    }
    if (!chosen) {
      setFlash({ kind: 'error', text: copy.noFile });
      return;
    }
    busy.current = true;
    setUploading(true);
    setFlash(null);
    const result = await calls.upload(listType, chosen);
    busy.current = false;
    setUploading(false);
    if (!result.ok) {
      setFlash({ kind: 'error', text: importErrorMessage(result) });
      return;
    }
    setFile(null);
    setFileKey((n) => n + 1);
    open(result.data);
    setHistoryPage(1);
    void refreshHistory(1);
  }

  function onUpload() {
    return doUpload(type, file);
  }

  // A file chosen on a row of the HQ checklist is uploaded as that row's list.
  useEffect(() => {
    if (external) {
      setType(external.type);
      void doUpload(external.type, external.file);
    }
  }, [external?.nonce]);

  async function onAction(action: ImportAction) {
    if (busy.current || !current) {
      return;
    }
    busy.current = true;
    setWorking(action);
    setFlash(null);
    const result = await calls.action(current.id, action);
    busy.current = false;
    setWorking(null);
    if (!result.ok) {
      setFlash({ kind: 'error', text: importErrorMessage(result) });
      const fresh = await calls.one(current.id);
      if (fresh.ok) {
        setCurrent(fresh.data);
      }
      return;
    }
    setCurrent(result.data);
    void refreshHistory(historyPage);
  }

  if (!history && !current) {
    return (
      <SettingBlock title={copy.title} description={copy.description}>
        <Alert tone="danger">
          {initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError}
        </Alert>
      </SettingBlock>
    );
  }

  const state = current ? stateOf(current) : null;
  const problem = current ? batchProblemText(current.errorMessage) : null;
  const finished = current !== null && (current.status === 'POSTED' || current.status === 'FAILED');

  // Every column of the file, so the person sees what was read (Code, Name, Price, Active ...).
  const valueColumns: DataTableColumn<RowTable>[] = (
    current ? (importValueColumns[current.type as ImportType] ?? []) : []
  ).map((key) => ({
    id: key,
    header: copy.columnNames[key] ?? key,
    cell: (r: RowTable) => {
      const value = r.values[key];
      return value === null || value === undefined || value === '' ? '—' : String(value);
    },
  }));
  const lastColumn: DataTableColumn<RowTable> | null =
    view === 'EXCEPTION'
      ? {
          id: 'problem',
          header: copy.rowColumns.problem,
          cell: (r) =>
            copy.problemLine
              .replace('{reason}', copy.rowReasons[r.reason ?? ''] ?? copy.fileFallback)
              .replace('{column}', copy.columnNames[r.field ?? ''] ?? r.field ?? ''),
        }
      : view === 'POSTED'
        ? null
        : {
            id: 'action',
            header: copy.rowColumns.action,
            cell: (r) => copy.actions[r.action ?? 'NONE'] ?? '',
          };
  const rowColumns: DataTableColumn<RowTable>[] = [
    { id: 'row', header: copy.rowColumns.row, nowrap: true, cell: (r) => r.rowNumber },
    ...(valueColumns.length > 0
      ? valueColumns
      : [{ id: 'value', header: copy.rowColumns.value, cell: (r: RowTable) => r.matchKey }]),
    ...(lastColumn ? [lastColumn] : []),
  ];

  const historyColumns: DataTableColumn<ImportBatch>[] = [
    {
      id: 'when',
      header: copy.historyColumns.when,
      nowrap: true,
      cell: (b) => formatDateOnly(b.createdAt),
    },
    { id: 'list', header: copy.historyColumns.list, cell: (b) => copy.types[b.type] ?? b.type },
    { id: 'file', header: copy.historyColumns.file, hideOnPhone: true, cell: (b) => b.fileName },
    {
      id: 'by',
      header: copy.historyColumns.by,
      hideOnPhone: true,
      cell: (b) => b.createdByName ?? '—',
    },
    {
      id: 'state',
      header: copy.historyColumns.state,
      cell: (b) => {
        const s = stateOf(b);
        return <Badge variant={s.variant}>{copy.states[s.key]}</Badge>;
      },
    },
    {
      id: 'rows',
      header: copy.historyColumns.rows,
      nowrap: true,
      hideOnPhone: true,
      cell: (b) => b.totalRows,
    },
    {
      id: 'open',
      header: copy.historyColumns.open,
      cell: (b) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`${b.fileName}: ${copy.open}`}
          onClick={() => open(b, true)}
        >
          {copy.open}
        </Button>
      ),
    },
  ];

  const totalRowPages = rows ? Math.max(Math.ceil(rows.total / rows.pageSize), 1) : 1;
  const totalHistoryPages = history ? Math.max(Math.ceil(history.total / history.pageSize), 1) : 1;

  return (
    <div className="sb-page">
      {hideForm ? null : (
        <Panel label={copy.title}>
          <BlockDescription>{copy.description}</BlockDescription>
          <div className="sb-form-grid">
            <div className="sb-field">
              <SelectField
                label={copy.typeLabel}
                value={type}
                onChange={(event) => setType(event.target.value as ImportType)}
              >
                {types.map((t) => (
                  <option key={t} value={t}>
                    {copy.types[t]}
                  </option>
                ))}
              </SelectField>
              <a
                className="upload-sample-link type-label text-primary underline-offset-4 hover:underline"
                href={calls.template(type)}
              >
                {copy.sample}
              </a>
              <p className="type-small text-muted-foreground">{copy.typeHints[type]}</p>
            </div>
            <div className="sb-field">
              <label className="field-label">
                {copy.fileLabel}
                <input
                  key={fileKey}
                  type="file"
                  className="field-input upload-file-input"
                  accept={importScreenConfig.accept}
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          </div>
          <div className="sb-foot">
            {openingStockHref ? (
              <p className="type-small text-muted-foreground sb-foot-info">
                {copy.openingStockPointer}{' '}
                <a
                  className="text-primary underline-offset-4 hover:underline"
                  href={openingStockHref}
                >
                  {copy.openingStockLink}
                </a>
              </p>
            ) : null}
            <Button
              type="button"
              className="upload-go"
              onClick={() => void onUpload()}
              disabled={uploading}
            >
              {uploading ? copy.uploading : copy.upload}
            </Button>
          </div>
        </Panel>
      )}
      {flash ? (
        <p
          role={flash.kind === 'error' ? 'alert' : 'status'}
          className={`type-label ${flash.kind === 'error' ? 'text-destructive' : 'text-foreground'}`}
        >
          {flash.text}
        </p>
      ) : null}

      {current && state ? (
        <section
          ref={batchRef}
          className="sb-batch"
          aria-label={copy.batchTitle.replace('{name}', current.fileName)}
        >
          <div className="cluster-between">
            <h3 className="type-label-strong">
              {copy.batchTitle.replace('{name}', current.fileName)}
            </h3>
            <Badge variant={state.variant}>{copy.states[state.key]}</Badge>
          </div>
          {problem ? <Alert tone="danger">{problem}</Alert> : null}
          {current.status === 'PREVIEWED' || current.status === 'APPROVED' ? (
            <p className="type-label">
              {copy.counts
                .replace('{total}', String(current.totalRows))
                .replace('{valid}', String(current.validRows))
                .replace('{unchanged}', String(current.unchangedRows))
                .replace('{problems}', String(current.exceptionRows))}
            </p>
          ) : null}
          {current.status === 'POSTED' ? (
            <p className="type-label">
              {copy.savedCounts.replace('{posted}', String(current.postedRows))}
            </p>
          ) : null}

          <div className="cluster">
            {current.status === 'PREVIEWED' && !running ? (
              <Button
                type="button"
                disabled={working !== null || current.validRows < 1}
                onClick={() => void onAction('approve')}
              >
                {copy.approve}
              </Button>
            ) : null}
            {current.status === 'APPROVED' && !running ? (
              <Button
                type="button"
                disabled={working !== null}
                onClick={() => void onAction('post')}
              >
                {current.runStatus === 'POST_FAILED' ? copy.retry : copy.save}
              </Button>
            ) : null}
            {(current.status === 'DRAFT' ||
              current.status === 'PREVIEWED' ||
              current.status === 'APPROVED') &&
            !(current.runStatus === 'POSTING' && !current.runStale) ? (
              <Button
                type="button"
                variant="outline"
                disabled={working !== null}
                onClick={() => void onAction('cancel')}
              >
                {copy.cancel}
              </Button>
            ) : null}
            {finished ? (
              <Button type="button" variant="outline" onClick={() => setCurrent(null)}>
                {copy.another}
              </Button>
            ) : null}
          </div>

          {rows && current.status !== 'FAILED' ? (
            <div className="section-stack">
              <div className="cluster">
                <h4 className="type-label-strong">
                  {view === 'EXCEPTION'
                    ? copy.problemsTitle
                    : view === 'POSTED'
                      ? copy.savedTitle
                      : copy.okTitle}
                </h4>
                {current.exceptionRows > 0 &&
                (current.status === 'POSTED' ? current.postedRows : current.validRows) > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setRowView(view === 'EXCEPTION' ? primaryView : 'EXCEPTION');
                      setRowPage(1);
                    }}
                  >
                    {view === 'EXCEPTION'
                      ? current.status === 'POSTED'
                        ? copy.savedTitle
                        : copy.okTitle
                      : copy.problemsTitle}
                  </Button>
                ) : null}
              </div>
              {rows.items.length === 0 ? (
                <p className="type-label text-muted-foreground">
                  {view === 'EXCEPTION' ? copy.noProblems : copy.noRows}
                </p>
              ) : (
                <DataTable<RowTable>
                  ariaLabel={
                    view === 'EXCEPTION'
                      ? copy.problemsTitle
                      : view === 'POSTED'
                        ? copy.savedTitle
                        : copy.okTitle
                  }
                  columns={rowColumns}
                  stacksBelow="medium"
                  rows={rows.items.map((r) => ({ ...r, id: String(r.rowNumber) }))}
                  stackOnPhone
                />
              )}
              <Pagination
                page={rows.page}
                totalPages={totalRowPages}
                total={rows.total}
                previousLabel={paging.previous}
                nextLabel={paging.next}
                pageOfLabel={paging.pageOf}
                totalLabel={paging.total}
                onPrevious={() => setRowPage((p) => Math.max(p - 1, 1))}
                onNext={() => setRowPage((p) => Math.min(p + 1, totalRowPages))}
              />
            </div>
          ) : null}
        </section>
      ) : null}

      {base && current?.type === 'STAFF' && current.status === 'POSTED' ? (
        <StaffCredentialsPanel base={base} batchId={current.id} />
      ) : null}

      <Panel title={copy.historyTitle} table>
        {!history || history.items.length === 0 ? (
          <p className="type-label text-muted-foreground">{copy.emptyHistory}</p>
        ) : (
          <>
            <DataTable<ImportBatch>
              ariaLabel={copy.historyTitle}
              columns={historyColumns}
              rows={history.items}
              stacksBelow="snug"
              stackOnPhone
            />
            <Pagination
              page={history.page}
              totalPages={totalHistoryPages}
              total={history.total}
              previousLabel={paging.previous}
              nextLabel={paging.next}
              pageOfLabel={paging.pageOf}
              totalLabel={paging.total}
              onPrevious={() => setHistoryPage((p) => Math.max(p - 1, 1))}
              onNext={() => setHistoryPage((p) => Math.min(p + 1, totalHistoryPages))}
            />
          </>
        )}
      </Panel>
    </div>
  );
}
