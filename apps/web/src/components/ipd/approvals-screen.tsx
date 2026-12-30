'use client';

import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useBedChange } from '@/components/ipd/bed-dialogs';
import { CancelApprovals } from '@/components/ipd/cancel-approvals';
import { IpdCard, KeyValues } from '@/components/ipd/ipd-ui';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { InputField } from '@/components/ui/field';
import { refusalOf, type FieldErrors } from '@/components/ui/field-errors';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { TwoLine } from '@/components/ui/two-line';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { ipdGet } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors } from '@/lib/ipd/errors';
import type { CancelList, DecidedRefund, RefundList, WaitingRefund } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';

/** The patient, and under the name the IP number: a link to the patient file for who may open it. */
function Who({ request, link }: { request: DecidedRefund; link: boolean }) {
  return (
    <TwoLine
      primary={request.patientName}
      secondary={
        link ? (
          <Link href={`/app/ipd/admissions/${request.admissionId}`} className="underline">
            {request.ipNumber}
          </Link>
        ) : (
          request.ipNumber
        )
      }
    />
  );
}

/** The box of one payment mode's reference. */
const referenceBox = (modeCode: string) => `reference:${modeCode}`;

/** The box a refused approval is about: the API names a mode, or `references` with the mode beside it. */
function approveFields(request: WaitingRefund, refused: PatientsApiError): FieldErrors {
  if (refused.code !== 'IPD_INVALID') return {};
  const mode = refused.field === 'references' ? refused.paymentModeCode : refused.field;
  if (request.lines.some((l) => l.modeCode === mode)) {
    const needed = refused.reason === 'REQUIRED' || refused.reason === 'REFERENCE_REQUIRED';
    return {
      [referenceBox(mode!)]: needed
        ? staffCopy.ipd.fieldErrors.reference
        : ipdErrorMessage(refused),
    };
  }
  return ipdFieldErrors(refused, { note: ['note', staffCopy.ipd.errors.reasons.REQUIRED!] });
}

/** Approve: where the money goes back, with a reference number for each mode that needs one. */
function ApproveDialog({
  request,
  onClose,
  onDone,
}: {
  request: WaitingRefund;
  onClose: () => void;
  onDone: () => void;
}) {
  const copy = staffCopy.ipd.approvals;
  const [references, setReferences] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const change = useBedChange(onDone, (refused) => approveFields(request, refused));
  const close = () => change.close(onClose);
  const title = fill(copy.approveTitle, { amount: formatPaise(request.amountPaise) });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(
      ...request.lines.map(
        (l) =>
          l.requiresReference &&
          !(references[l.modeCode] ?? '').trim() &&
          ([
            referenceBox(l.modeCode),
            fill(copy.needReference, { mode: l.modeName }),
            staffCopy.ipd.fieldErrors.reference,
          ] as const),
      ),
    );
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    void change.send(`refund-requests/${request.id}/approve`, {
      // what was shown: refused if the money would now go back another way
      lines: request.lines.map((l) => ({ modeCode: l.modeCode, amountPaise: l.amountPaise })),
      references,
      ...(note.trim() ? { note: note.trim() } : {}),
    });
  }

  return (
    <Modal form title={title} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">
          {request.patientName} · {request.ipNumber}
        </p>
        <p className="type-small text-muted-foreground">{copy.goesBack}</p>
        <KeyValues rows={request.lines.map((l) => [l.modeName, formatPaise(l.amountPaise)])} />
        {request.lines
          .filter((l) => l.requiresReference)
          .map((l) => (
            <InputField
              key={l.modeCode}
              label={fill(copy.reference, { mode: l.modeName })}
              value={references[l.modeCode] ?? ''}
              maxLength={64}
              error={change.fields.errors[referenceBox(l.modeCode)]}
              onChange={(e) => {
                change.fields.clear(referenceBox(l.modeCode));
                setReferences((r) => ({ ...r, [l.modeCode]: e.target.value }));
              }}
            />
          ))}
        <InputField
          label={copy.noteOptional}
          value={note}
          maxLength={160}
          error={change.fields.errors.note}
          onChange={(e) => {
            change.fields.clear('note');
            setNote(e.target.value);
          }}
        />
        <div className="settings-actions ipd-dialog-foot">
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving ? staffCopy.ipd.admit.saving : copy.approve}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function DeclineDialog({
  request,
  onClose,
  onDone,
}: {
  request: WaitingRefund;
  onClose: () => void;
  onDone: () => void;
}) {
  const copy = staffCopy.ipd.approvals;
  const [note, setNote] = useState('');
  const lines = staffCopy.ipd.fieldErrors;
  const change = useBedChange(onDone, (refused) =>
    ipdFieldErrors(refused, { note: ['note', lines.reason] }),
  );
  const close = () => change.close(onClose);
  const title = fill(copy.declineTitle, { amount: formatPaise(request.amountPaise) });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(!note.trim() && ['note', copy.needNote, lines.reason]);
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    void change.send(`refund-requests/${request.id}/reject`, { note: note.trim() });
  }

  return (
    <Modal form title={title} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">
          {request.patientName} · {request.ipNumber}
        </p>
        <InputField
          label={copy.declineNote}
          value={note}
          maxLength={160}
          error={change.fields.errors.note}
          onChange={(e) => {
            change.fields.clear('note');
            setNote(e.target.value);
          }}
        />
        <div className="settings-actions ipd-dialog-foot">
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving ? staffCopy.ipd.admit.saving : copy.decline}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** A part of the refunds: its own card, or a sub-heading inside the one panel of another page. */
function Block({
  embedded,
  title,
  children,
}: {
  embedded?: boolean;
  title: string;
  children: ReactNode;
}) {
  if (!embedded) return <IpdCard title={title}>{children}</IpdCard>;
  return (
    <div className="billing-subsection">
      <h3 className="type-label-strong">{title}</h3>
      {children}
    </div>
  );
}

/**
 * What waits for a decision, each kind only for who may decide it: cancellations of admissions, and deposit
 * refunds, with those decided in the last 7 days.
 */
export function ApprovalsScreen({
  initial,
  initialErrorCode,
  canOpenFiles = true,
  refunds = true,
  cancellations = null,
  title,
  description,
  embedded,
}: {
  initial: RefundList | null;
  initialErrorCode: string | null;
  /** ipd.admissions.read: without it the IP number is not a link. */
  canOpenFiles?: boolean;
  /** ipd.refunds.approve: the refund cards. */
  refunds?: boolean;
  /** ipd.setup.write: the cancellation cards, with what the server read. */
  cancellations?: { initial: CancelList | null; errorCode: string | null } | null;
  /** Other words for the heading, where the refunds are one section of another page. */
  title?: string;
  description?: string;
  /** One section of another page: a section heading in place of the page header. */
  embedded?: boolean;
}) {
  const copy = staffCopy.ipd.approvals;
  const [list, setList] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [dialog, setDialog] = useState<{ kind: 'approve' | 'decline'; id: string } | null>(null);

  async function reload() {
    setDialog(null);
    const result = await ipdGet<RefundList>('refund-requests');
    if (result.ok) {
      setList(result.data);
      setError(null);
    } else {
      setError(ipdErrorMessage(result));
    }
  }

  const picked = dialog ? list?.waiting.find((r) => r.id === dialog.id) : undefined;
  const heading = title ?? copy.title;
  const lead = [description ?? copy.description, refunds ? copy.refundNote : '']
    .filter(Boolean)
    .join(' ');

  const body = (
    <>
      {embedded ? null : <PageHeader title={heading} description={lead} />}
      {cancellations ? (
        <CancelApprovals
          initial={cancellations.initial}
          initialErrorCode={cancellations.errorCode}
          canOpenFiles={canOpenFiles}
        />
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!refunds ? null : !list ? (
        error ? null : (
          <Alert tone="danger">{copy.loadError}</Alert>
        )
      ) : (
        <>
          <StatRow>
            <StatCard
              tone="amber"
              icon={<Clock />}
              label={copy.waiting}
              value={list.counts.waiting}
            />
            <StatCard
              tone="green"
              icon={<CheckCircle2 />}
              label={copy.approvedThisMonth}
              value={list.counts.approvedThisMonth}
            />
            <StatCard
              tone="rose"
              icon={<XCircle />}
              label={copy.declinedThisMonth}
              value={list.counts.rejectedThisMonth}
            />
          </StatRow>
          <Block embedded={embedded} title={copy.requests}>
            {list.counts.waiting > list.waiting.length ? (
              <p className="type-small text-muted-foreground">
                {fill(copy.firstWaiting, {
                  n: String(list.waiting.length),
                  total: String(list.counts.waiting),
                })}
              </p>
            ) : null}
            {list.waiting.length === 0 ? (
              <EmptyState compact title={copy.none} />
            ) : (
              <DataTable<WaitingRefund>
                ariaLabel={copy.requests}
                stackOnPhone
                rows={list.waiting}
                columns={[
                  {
                    id: 'patient',
                    header: copy.patient,
                    cell: (r) => <Who request={r} link={canOpenFiles} />,
                  },
                  {
                    id: 'by',
                    header: copy.askedBy,
                    labelOnPhone: true,
                    cell: (r) => r.requestedBy,
                  },
                  {
                    id: 'deposit',
                    header: copy.deposit,
                    labelOnPhone: true,
                    align: 'end',
                    cell: (r) => formatPaise(r.depositPaise),
                  },
                  {
                    id: 'refund',
                    header: copy.refund,
                    labelOnPhone: true,
                    align: 'end',
                    cell: (r) => formatPaise(r.amountPaise),
                  },
                  { id: 'note', header: copy.note, cell: (r) => r.reason },
                  {
                    id: 'decide',
                    header: copy.decide,
                    align: 'end',
                    cell: (r) =>
                      r.mine ? (
                        <span className="type-small text-muted-foreground">{copy.own}</span>
                      ) : (
                        <div className="row-actions">
                          <Button
                            type="button"
                            size="sm"
                            variant="success"
                            onClick={() => setDialog({ kind: 'approve', id: r.id })}
                          >
                            {copy.approve}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            onClick={() => setDialog({ kind: 'decline', id: r.id })}
                          >
                            {copy.decline}
                          </Button>
                        </div>
                      ),
                  },
                ]}
              />
            )}
          </Block>
          <Block embedded={embedded} title={copy.decidedTitle}>
            {list.moreDecided ? (
              <p className="type-small text-muted-foreground">
                {fill(copy.latestOnly, { n: String(list.decided.length) })}
              </p>
            ) : null}
            {list.decided.length === 0 ? (
              <EmptyState compact title={copy.noneDecided} />
            ) : (
              <DataTable<DecidedRefund>
                ariaLabel={copy.decidedTitle}
                stackOnPhone
                rows={list.decided}
                columns={[
                  {
                    id: 'when',
                    header: copy.when,
                    nowrap: true,
                    cell: (r) => (r.decidedAt ? formatDateAndTime(r.decidedAt) : ''),
                  },
                  {
                    id: 'patient',
                    header: copy.patient,
                    cell: (r) => <Who request={r} link={canOpenFiles} />,
                  },
                  {
                    id: 'amount',
                    header: copy.amount,
                    labelOnPhone: true,
                    align: 'end',
                    cell: (r) => formatPaise(r.amountPaise),
                  },
                  {
                    id: 'by',
                    header: copy.decidedBy,
                    labelOnPhone: true,
                    cell: (r) => r.decidedBy ?? '',
                  },
                  {
                    id: 'result',
                    header: copy.result,
                    cell: (r) => (
                      <span className="flex flex-wrap gap-[var(--space-2)]">
                        <Badge variant={r.status === 'APPROVED' ? 'success' : 'danger'}>
                          {r.status === 'APPROVED' ? copy.approvedResult : copy.declinedResult}
                        </Badge>
                        {r.direct ? <Badge variant="warning">{copy.onePerson}</Badge> : null}
                      </span>
                    ),
                  },
                ]}
              />
            )}
          </Block>
        </>
      )}
      {dialog?.kind === 'approve' && picked ? (
        <ApproveDialog
          request={picked}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog?.kind === 'decline' && picked ? (
        <DeclineDialog
          request={picked}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
    </>
  );
  return embedded ? (
    <Panel table title={heading} hint={lead} className="billing-list">
      {body}
    </Panel>
  ) : (
    <div className="section-stack">{body}</div>
  );
}
