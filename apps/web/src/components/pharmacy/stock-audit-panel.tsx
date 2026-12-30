'use client';

import { useCallback, useEffect, useState } from 'react';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import { actionErrorMessage } from '@/lib/pharmacy/actions-errors';
import {
  approveAudit,
  cancelAudit,
  getAudit,
  listAudits,
  saveCounts,
  startAudit,
} from '@/lib/pharmacy/actions-client';
import type {
  AuditDetail,
  AuditLine,
  AuditSelection,
  AuditStatus,
  AuditSummary,
  Paged,
} from '@/lib/pharmacy/actions-types';
import { dateText } from '@/lib/pharmacy/stock-format';
import { Panel } from '@/components/ui/panel';

const copy = staffCopy.pharmacy.actions.audit;
const paging = staffCopy.pagination;
const none = staffCopy.pharmacy.actions.none;
const WHOLE = /^\d{1,7}$/;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const EMPTY_SELECTION: AuditSelection = {
  note: '',
  q: '',
  category: '',
  letterFrom: '',
  letterTo: '',
};
const VARIANT: Record<AuditStatus, BadgeVariant> = {
  OPEN: 'info',
  APPROVED: 'success',
  CANCELLED: 'neutral',
};

/**
 * The stock audit: start a count sheet, type the counts, then an administrator approves it (the differences become
 * corrections) or cancels it. One audit is open at a time. The counts are typed here and kept only when saved.
 */
export function StockAuditPanel({
  canAudit,
  onChanged,
}: {
  canAudit: boolean;
  onChanged: () => void;
}) {
  const [page, setPage] = useState(1);
  const [history, setHistory] = useState<Paged<AuditSummary> | null>(null);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [selection, setSelection] = useState<AuditSelection>(EMPTY_SELECTION);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listAudits(page).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setHistory(result.data);
        setError(false);
      } else {
        setError(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [page, tick]);

  const reload = useCallback(() => {
    setTick((n) => n + 1);
    onChanged();
  }, [onChanged]);

  async function onStart() {
    setBusy(true);
    setMessage(null);
    const result = await startAudit(selection);
    setBusy(false);
    if (!result.ok) {
      // an audit may already be open (started by someone else): the list below then shows it
      setMessage(actionErrorMessage(result));
      setTick((n) => n + 1);
      return;
    }
    setSelection(EMPTY_SELECTION);
    reload();
    setOpenId(result.data.id);
  }

  const open = history?.items.find((a) => a.status === 'OPEN') ?? null;
  const totalPages = history ? Math.max(Math.ceil(history.total / history.pageSize), 1) : 1;
  const columns: DataTableColumn<AuditSummary>[] = [
    {
      id: 'when',
      header: copy.historyColumns.when,
      cell: (a) => formatDateTime(a.createdAt),
      nowrap: true,
    },
    {
      id: 'status',
      header: copy.historyColumns.status,
      cell: (a) => <Badge variant={VARIANT[a.status]}>{copy.status[a.status]}</Badge>,
    },
    {
      id: 'counted',
      header: copy.historyColumns.counted,
      cell: (a) => `${a.countedCount} / ${a.lineCount}`,
      nowrap: true,
      hideOnPhone: true,
    },
    {
      id: 'changed',
      header: copy.historyColumns.changed,
      cell: (a) =>
        a.linesChanged === null
          ? none
          : copy.changed
              .replace('{lines}', String(a.linesChanged))
              .replace('{plus}', String(a.unitsPlus ?? 0))
              .replace('{minus}', String(a.unitsMinus ?? 0)),
      hideOnPhone: true,
    },
    {
      id: 'open',
      header: copy.historyColumns.open,
      cell: (a) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-haspopup="dialog"
          onClick={() => setOpenId(a.id)}
        >
          {copy.open}
        </Button>
      ),
    },
  ];

  return (
    <div className="section-stack">
      <Panel title={staffCopy.pharmacy.actions.sections.audit ?? ''}>
        <p className="ph-panel-hint">{copy.description}</p>
        <div className="ph-panel-body">
          {open ? (
            <Alert tone="info" title={copy.openTitle}>
              <span>
                {copy.started.replace('{when}', formatDateTime(open.createdAt))}.{' '}
                {copy.progress
                  .replace('{counted}', String(open.countedCount))
                  .replace('{total}', String(open.lineCount))
                  .replace('{differences}', String(open.differenceLines))}
              </span>{' '}
              <Button type="button" size="sm" variant="outline" onClick={() => setOpenId(open.id)}>
                {copy.open}
              </Button>
            </Alert>
          ) : history ? (
            <div className="section-stack">
              <h3 className="type-label-strong">{copy.selectionTitle}</h3>
              <p className="type-small text-muted-foreground">{copy.selectionHint}</p>
              <div className="ph-toolbar">
                <InputField
                  label={copy.selectionSearch}
                  value={selection.q}
                  maxLength={60}
                  onChange={(event) => setSelection((x) => ({ ...x, q: event.target.value }))}
                />
                <InputField
                  label={copy.selectionCategory}
                  value={selection.category}
                  maxLength={60}
                  onChange={(event) =>
                    setSelection((x) => ({ ...x, category: event.target.value }))
                  }
                />
                <SelectField
                  label={copy.selectionFrom}
                  value={selection.letterFrom}
                  onChange={(event) =>
                    setSelection((x) => ({
                      ...x,
                      letterFrom: event.target.value,
                      letterTo: event.target.value ? x.letterTo : '',
                    }))
                  }
                >
                  <option value="">{copy.selectionAny}</option>
                  {LETTERS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label={copy.selectionTo}
                  value={selection.letterTo}
                  disabled={!selection.letterFrom}
                  onChange={(event) =>
                    setSelection((x) => ({ ...x, letterTo: event.target.value }))
                  }
                >
                  <option value="">{copy.selectionAny}</option>
                  {LETTERS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </SelectField>
              </div>
              <div className="ph-toolbar">
                <InputField
                  label={copy.note}
                  value={selection.note}
                  maxLength={300}
                  onChange={(event) => setSelection((x) => ({ ...x, note: event.target.value }))}
                />
              </div>
              <div className="ph-dialog-foot">
                <Button type="button" onClick={() => void onStart()} disabled={busy}>
                  {busy ? copy.starting : copy.start}
                </Button>
              </div>
            </div>
          ) : null}
          {message ? <Alert tone="danger">{message}</Alert> : null}
        </div>
      </Panel>
      <Panel title={copy.historyTitle} table>
        <div className="ph-panel-body">
          {error && !history ? (
            <ErrorState
              message={staffCopy.pharmacy.actions.loadError}
              onRetry={() => setTick((n) => n + 1)}
            />
          ) : !history ? (
            <p className="type-label text-muted-foreground">{staffCopy.pharmacy.actions.loading}</p>
          ) : history.items.length === 0 ? (
            <p className="type-label text-muted-foreground">{copy.historyEmpty}</p>
          ) : (
            <DataTable
              columns={columns}
              rows={history.items}
              ariaLabel={copy.historyTitle}
              stackOnPhone
            />
          )}
          <Pagination
            page={history ? history.page : 1}
            totalPages={totalPages}
            total={history ? history.total : 0}
            previousLabel={paging.previous}
            nextLabel={paging.next}
            pageOfLabel={paging.pageOf}
            totalLabel={paging.total}
            onPrevious={() => setPage((p) => Math.max(p - 1, 1))}
            onNext={() => setPage((p) => Math.min(p + 1, totalPages))}
          />
          {openId ? (
            <AuditModal
              id={openId}
              canAudit={canAudit}
              onClose={() => setOpenId(null)}
              onChanged={reload}
            />
          ) : null}
        </div>
      </Panel>
    </div>
  );
}

function AuditModal({
  id,
  canAudit,
  onClose,
  onChanged,
}: {
  id: string;
  canAudit: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const c = copy.columns;
  const [audit, setAudit] = useState<AuditDetail | null>(null);
  const [failed, setFailed] = useState(false);
  // what is typed and not yet saved: line id -> text
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'save' | 'approve' | 'cancel' | null>(null);
  const [message, setMessage] = useState<{ tone: 'danger' | 'success'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getAudit(id).then((result) => {
      if (cancelled) return;
      if (result.ok) setAudit(result.data);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const isOpen = audit?.status === 'OPEN';
  const pending = Object.entries(typed).filter(([lineId, text]) => {
    const line = audit?.lines.find((l) => l.id === lineId);
    return (
      line &&
      text.trim() !== '' &&
      (line.movedSince || text.trim() !== String(line.countedUnits ?? ''))
    );
  });

  async function onSave(): Promise<boolean> {
    if (pending.length === 0) {
      setMessage({ tone: 'danger', text: copy.nothingToSave });
      return false;
    }
    if (pending.some(([, text]) => !WHOLE.test(text.trim()))) {
      setMessage({ tone: 'danger', text: copy.needCount });
      return false;
    }
    setBusy('save');
    setMessage(null);
    const result = await saveCounts(
      id,
      pending.map(([lineId, text]) => ({ lineId, countedUnits: Number(text.trim()) })),
    );
    setBusy(null);
    if (!result.ok) {
      setMessage({ tone: 'danger', text: actionErrorMessage(result) });
      return false;
    }
    setAudit(result.data);
    setTyped({});
    setMessage({ tone: 'success', text: copy.saved });
    onChanged();
    return true;
  }

  async function onApprove() {
    if (pending.length > 0) {
      setMessage({ tone: 'danger', text: copy.unsaved });
      return;
    }
    setBusy('approve');
    setMessage(null);
    const result = await approveAudit(id);
    setBusy(null);
    if (!result.ok) return setMessage({ tone: 'danger', text: actionErrorMessage(result) });
    setAudit(result.data);
    onChanged();
  }

  async function onCancel() {
    setBusy('cancel');
    setMessage(null);
    const result = await cancelAudit(id);
    setBusy(null);
    if (!result.ok) return setMessage({ tone: 'danger', text: actionErrorMessage(result) });
    setAudit(result.data);
    onChanged();
  }

  const columns: DataTableColumn<AuditLine>[] = [
    {
      id: 'medicine',
      header: c.medicine,
      cell: (l) => (
        <>
          <span className="type-label-strong">{l.medicineName ?? none}</span>
          {l.movedSince && isOpen ? (
            <>
              {' '}
              <Badge variant="warning">{copy.movedSince}</Badge>{' '}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setTyped((t) => ({ ...t, [l.id]: '' }));
                  document.getElementById(`count-${l.id}`)?.focus();
                }}
              >
                {copy.recount}
              </Button>
            </>
          ) : null}
        </>
      ),
    },
    {
      id: 'batch',
      header: c.batch,
      cell: (l) => (
        <>
          {l.batchNumber ?? none}
          {l.expiryDate ? ` · ${dateText(l.expiryDate)}` : ''}
        </>
      ),
      hideOnPhone: true,
    },
    {
      id: 'system',
      header: c.system,
      // a batch below 0 (sold before its goods were entered) is counted against its negative figure
      cell: (l) =>
        l.systemUnits < 0 ? (
          <span className="inline-flex flex-wrap items-center justify-end gap-[var(--sp-1)]">
            <span className="text-destructive font-semibold" data-testid="audit-negative">
              {`−${-l.systemUnits}`}
            </span>
            <Badge variant="danger">{staffCopy.pharmacy.stock.shelf.negative}</Badge>
          </span>
        ) : (
          l.systemUnits
        ),
      nowrap: true,
      align: 'end',
    },
    {
      id: 'counted',
      header: c.counted,
      cell: (l) =>
        isOpen ? (
          <InputField
            label={`${c.counted}: ${l.medicineName ?? ''} ${l.batchNumber ?? ''}`}
            hideLabel
            inputMode="numeric"
            maxLength={7}
            id={`count-${l.id}`}
            placeholder={l.movedSince ? copy.recountPlaceholder : undefined}
            value={
              typed[l.id] ?? (l.countedUnits === null || l.movedSince ? '' : String(l.countedUnits))
            }
            onChange={(event) => setTyped((t) => ({ ...t, [l.id]: event.target.value }))}
          />
        ) : l.countedUnits === null ? (
          none
        ) : (
          l.countedUnits
        ),
      nowrap: true,
      align: 'end',
    },
    {
      id: 'difference',
      header: c.difference,
      cell: (l) =>
        l.difference === null ? none : l.difference > 0 ? `+${l.difference}` : l.difference,
      nowrap: true,
      align: 'end',
    },
  ];

  return (
    <Modal
      wide
      title={copy.detailTitle.replace('{when}', audit ? formatDateTime(audit.createdAt) : '…')}
      onClose={onClose}
      form
      footer={
        audit && !failed ? (
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              {copy.close}
            </Button>
            {isOpen && canAudit ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void onCancel()}
                  disabled={busy !== null}
                >
                  {busy === 'cancel' ? copy.cancelling : copy.cancelAudit}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="ph-foot-wrap"
                  onClick={() => void onApprove()}
                  disabled={busy !== null || audit.movedCount > 0}
                >
                  {busy === 'approve' ? copy.approving : copy.approve}
                </Button>
              </>
            ) : null}
            {isOpen ? (
              <Button type="button" onClick={() => void onSave()} disabled={busy !== null}>
                {busy === 'save' ? copy.saving : copy.saveCounts}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {failed ? (
        <Alert tone="danger">{staffCopy.pharmacy.actions.loadError}</Alert>
      ) : !audit ? (
        <p className="type-label text-muted-foreground">{staffCopy.pharmacy.actions.loading}</p>
      ) : (
        <div className="section-stack">
          <p className="type-small text-muted-foreground">
            <Badge variant={VARIANT[audit.status]}>{copy.status[audit.status]}</Badge>{' '}
            {copy.progress
              .replace('{counted}', String(audit.countedCount))
              .replace('{total}', String(audit.lineCount))
              .replace('{differences}', String(audit.differenceLines))}
            {audit.linesChanged !== null
              ? ` ${copy.changed
                  .replace('{lines}', String(audit.linesChanged))
                  .replace('{plus}', String(audit.unitsPlus ?? 0))
                  .replace('{minus}', String(audit.unitsMinus ?? 0))}.`
              : ''}
          </p>
          <DataTable columns={columns} rows={audit.lines} ariaLabel={copy.openTitle} />
          {isOpen && audit.movedCount > 0 ? (
            <Alert tone="warning">
              {copy.movedWarning.replace('{n}', String(audit.movedCount))}
            </Alert>
          ) : null}
          {isOpen && canAudit ? (
            <p className="type-small text-muted-foreground">{copy.approveNote}</p>
          ) : null}
          {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
        </div>
      )}
    </Modal>
  );
}
