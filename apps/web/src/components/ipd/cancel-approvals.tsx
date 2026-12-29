'use client';

import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useBedChange } from '@/components/ipd/bed-dialogs';
import { IpdCard, KeyValues } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { InputField } from '@/components/ui/field';
import { refusalOf } from '@/components/ui/field-errors';
import { Modal } from '@/components/ui/modal';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { TwoLine } from '@/components/ui/two-line';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { bedName } from '@/lib/ipd/beds';
import { ipdGet } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors } from '@/lib/ipd/errors';
import type {
  CancelList,
  CancelRequestStatus,
  DecidedCancel,
  WaitingCancel,
} from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';

const TONES: Record<CancelRequestStatus, BadgeVariant> = {
  REQUESTED: 'warning',
  APPROVED: 'success',
  DECLINED: 'danger',
  CLOSED: 'info',
};

/** The patient and the IP number, linked to the patient file for who may open it. */
function Who({ request, link }: { request: DecidedCancel; link: boolean }) {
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

const bedOf = (r: WaitingCancel) =>
  r.bed
    ? bedName(r.bed.wardName, r.bed.bedNo, r.bed.bedsInWard)
    : staffCopy.ipd.cancelRequests.noBed;

/** What approving takes back, as label and value. */
function undone(r: WaitingCancel): [string, string][] {
  const copy = staffCopy.ipd.cancelRequests;
  if (r.orderName !== null) {
    return [
      [copy.order, r.orderName],
      ...(r.orderPricePaise === undefined
        ? []
        : [[copy.charge, formatPaise(r.orderPricePaise)] as [string, string]]),
    ];
  }
  return [
    [copy.bed, bedOf(r)],
    ...(r.dailyChargesPaise === undefined
      ? []
      : [[copy.daily, formatPaise(r.dailyChargesPaise)] as [string, string]]),
    [copy.unsigned, String(r.unsignedTally)],
  ];
}

/** Approve (a note is welcome) or decline (a note is needed). */
function DecisionDialog({
  kind,
  request,
  onClose,
  onDone,
}: {
  kind: 'approve' | 'decline';
  request: WaitingCancel;
  onClose: () => void;
  onDone: () => void;
}) {
  const copy = staffCopy.ipd.cancelRequests;
  const words = staffCopy.ipd.approvals;
  const lines = staffCopy.ipd.fieldErrors;
  const approving = kind === 'approve';
  const [note, setNote] = useState('');
  const change = useBedChange(onDone, (refused) =>
    ipdFieldErrors(refused, { note: ['note', lines.reason] }),
  );
  const close = () => change.close(onClose);
  const ofOrder = request.orderName !== null;
  const title = fill(
    approving
      ? ofOrder
        ? copy.approveOrderTitle
        : copy.approveTitle
      : ofOrder
        ? copy.declineOrderTitle
        : copy.declineTitle,
    { name: ofOrder ? request.orderName! : request.patientName },
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(!approving && !note.trim() && ['note', words.needNote, lines.reason]);
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    void change.send(
      `cancellation-requests/${request.id}/${approving ? 'approve' : 'reject'}`,
      note.trim() ? { note: note.trim() } : {},
    );
  }

  return (
    <Modal form title={title} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">
          {request.patientName} · {request.ipNumber}
        </p>
        <KeyValues rows={[[copy.reason, request.reason], ...(approving ? undone(request) : [])]} />
        {approving ? (
          <p className="type-small text-muted-foreground">
            {ofOrder ? copy.approveOrderText : copy.approveText}
          </p>
        ) : null}
        <InputField
          label={approving ? words.noteOptional : words.declineNote}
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
            {staffCopy.ipd.file.keep}
          </Button>
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving
              ? staffCopy.ipd.admit.saving
              : approving
                ? copy.approveSubmit
                : words.decline}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Requests to cancel an admission or an order that wait, and those decided in the last 7 days. */
export function CancelApprovals({
  initial,
  initialErrorCode,
  canOpenFiles,
}: {
  initial: CancelList | null;
  initialErrorCode: string | null;
  canOpenFiles: boolean;
}) {
  const copy = staffCopy.ipd.cancelRequests;
  const words = staffCopy.ipd.approvals;
  const [list, setList] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [dialog, setDialog] = useState<{ kind: 'approve' | 'decline'; id: string } | null>(null);

  async function reload() {
    setDialog(null);
    const result = await ipdGet<CancelList>('cancellation-requests');
    if (result.ok) {
      setList(result.data);
      setError(null);
    } else {
      setError(ipdErrorMessage(result));
    }
  }

  const picked = dialog ? list?.waiting.find((r) => r.id === dialog.id) : undefined;

  if (!list) {
    return <Alert tone="danger">{error ?? copy.loadError}</Alert>;
  }
  return (
    <>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <StatRow>
        <StatCard icon={<Clock />} tone="amber" label={copy.waiting} value={list.counts.waiting} />
        <StatCard
          icon={<CheckCircle2 />}
          tone="green"
          label={words.approvedThisMonth}
          value={list.counts.approvedThisMonth}
        />
        <StatCard
          icon={<XCircle />}
          tone="rose"
          label={words.declinedThisMonth}
          value={list.counts.declinedThisMonth}
        />
      </StatRow>
      <IpdCard title={copy.requests}>
        {list.counts.waiting > list.waiting.length ? (
          <p className="type-small text-muted-foreground">
            {fill(copy.firstWaiting, {
              n: String(list.waiting.length),
              total: String(list.counts.waiting),
            })}
          </p>
        ) : null}
        {list.waiting.length === 0 ? (
          <p className="type-label">{copy.none}</p>
        ) : (
          <DataTable<WaitingCancel>
            ariaLabel={copy.requests}
            stackOnPhone
            rows={list.waiting}
            columns={[
              {
                id: 'patient',
                header: words.patient,
                cell: (r) => <Who request={r} link={canOpenFiles} />,
              },
              {
                id: 'by',
                header: words.askedBy,
                labelOnPhone: true,
                cell: (r) => `${r.requestedBy}, ${formatDateAndTime(r.requestedAt)}`,
              },
              {
                id: 'what',
                header: copy.what,
                labelOnPhone: true,
                cell: (r) => r.orderName ?? copy.admission,
              },
              { id: 'reason', header: copy.reason, labelOnPhone: true, cell: (r) => r.reason },
              {
                id: 'undoes',
                header: copy.undoes,
                labelOnPhone: true,
                cell: (r) => (
                  <span className="type-small">
                    {undone(r)
                      .map(([label, value]) => `${label}: ${value}`)
                      .join(' · ')}
                  </span>
                ),
              },
              {
                id: 'decide',
                header: words.decide,
                align: 'end',
                cell: (r) =>
                  r.mine ? (
                    <span className="type-small text-muted-foreground">{words.own}</span>
                  ) : (
                    <div className="row-actions">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setDialog({ kind: 'approve', id: r.id })}
                      >
                        {words.approve}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDialog({ kind: 'decline', id: r.id })}
                      >
                        {words.decline}
                      </Button>
                    </div>
                  ),
              },
            ]}
          />
        )}
      </IpdCard>
      {list.decided.length > 0 ? (
        <IpdCard title={copy.decidedTitle}>
          {list.moreDecided ? (
            <p className="type-small text-muted-foreground">
              {fill(words.latestOnly, { n: String(list.decided.length) })}
            </p>
          ) : null}
          <DataTable<DecidedCancel>
            ariaLabel={copy.decidedTitle}
            stackOnPhone
            rows={list.decided}
            columns={[
              {
                id: 'when',
                header: words.when,
                nowrap: true,
                cell: (r) => (r.decidedAt ? formatDateAndTime(r.decidedAt) : ''),
              },
              {
                id: 'patient',
                header: words.patient,
                cell: (r) => <Who request={r} link={canOpenFiles} />,
              },
              {
                id: 'what',
                header: copy.what,
                labelOnPhone: true,
                cell: (r) => r.orderName ?? copy.admission,
              },
              {
                id: 'by',
                header: words.decidedBy,
                labelOnPhone: true,
                cell: (r) => r.decidedBy ?? '',
              },
              {
                id: 'result',
                header: words.result,
                cell: (r) => (
                  <Badge variant={TONES[r.status]}>
                    {r.status === 'CLOSED' && r.orderName !== null
                      ? copy.orderClosed
                      : copy.results[r.status]}
                  </Badge>
                ),
              },
            ]}
          />
        </IpdCard>
      ) : null}
      {dialog && picked ? (
        <DecisionDialog
          kind={dialog.kind}
          request={picked}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
    </>
  );
}
