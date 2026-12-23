'use client';

import { useState } from 'react';
import {
  CancelAdmissionDialog,
  CorrectTimeDialog,
  EditAdmissionDialog,
} from '@/components/ipd/admission-dialogs';
import { GiveBedDialog, TransferDialog } from '@/components/ipd/bed-dialogs';
import { MoneySection } from '@/components/ipd/money-section';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { bedName } from '@/lib/ipd/beds';
import { ipdGet } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { AccountView, AdmissionChange, AdmissionFile } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';
import { ageLabel, genderLabel } from '@/lib/patients/format';
import { printPaths } from '@/lib/print/direct-print';

/** The label of each detail the history names. */
function fieldLabel(field: string): string {
  const admit = staffCopy.ipd.admit;
  const file = staffCopy.ipd.file;
  const labels: Record<string, string> = {
    source: file.source,
    consultant: file.consultant,
    reason: file.reason,
    referredBy: file.referredBy,
    mlc: file.mlc,
    insured: file.insurance,
    insurerName: file.insurer,
    policyNumber: file.policy,
    attenderName: `${admit.attender}: ${admit.attenderName}`,
    attenderRelation: admit.relation,
    attenderPhone: `${admit.attender}: ${admit.phone}`,
    attenderAddress: `${admit.attender}: ${admit.address}`,
    admittedAt: file.admitted,
  };
  return labels[field] ?? field;
}

function changeLine(change: AdmissionChange['fields'][number]): string {
  const copy = staffCopy.ipd.file;
  const shown = (value: string | boolean | null) => {
    if (value === null || value === '') return copy.blank;
    if (typeof value === 'boolean') return value ? copy.yes : copy.no;
    if (change.field === 'source') return staffCopy.ipd.sources[value] ?? value;
    if (change.field === 'admittedAt') return formatDateAndTime(value);
    return value;
  };
  return fill(copy.change, {
    field: fieldLabel(change.field),
    old: shown(change.old),
    new: shown(change.new),
  });
}

/** The patient file overview: header, bed history, admission details and their changes. */
export function PatientFile({
  admissionId,
  initial,
  initialErrorCode,
  canAllot,
  canEdit,
  canAdmin,
  money = null,
}: {
  admissionId: string;
  initial: AdmissionFile | null;
  initialErrorCode: string | null;
  canAllot: boolean;
  /** ipd.admissions.create */
  canEdit: boolean;
  /** ipd.setup.write (Admin and Super Admin): correct the time, cancel. */
  canAdmin: boolean;
  /** Present with ipd.charges.read. */
  money?: {
    initial: AccountView | null;
    errorCode: string | null;
    canWrite: boolean;
    canApprove: boolean;
  } | null;
}) {
  const copy = staffCopy.ipd.file;
  const [file, setFile] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [dialog, setDialog] = useState<'give' | 'transfer' | 'edit' | 'time' | 'cancel' | null>(
    null,
  );

  async function reload() {
    setDialog(null);
    const result = await ipdGet<AdmissionFile>(`admissions/${admissionId}`);
    if (result.ok) {
      setFile(result.data);
      setError(null);
    } else {
      setError(ipdErrorMessage(result));
    }
  }

  if (!file) {
    return (
      <div className="section-stack">
        <PageHeader title={copy.title} />
        <Alert tone="danger">{error ?? copy.loadError}</Alert>
      </div>
    );
  }

  const open = file.status !== 'DISCHARGED' && file.status !== 'CANCELLED';
  const fact = (label: string, value: string | null | undefined) =>
    value ? (
      <div>
        <dt className="type-small text-muted-foreground">{label}</dt>
        <dd className="type-label">{value}</dd>
      </div>
    ) : null;
  const age = file.patient.ageYears === null ? '' : ageLabel(file.patient.ageYears);

  return (
    <div className="section-stack">
      <PageHeader
        title={file.patient.name}
        description={fill(copy.ipNumber, { n: file.ipNumber })}
        actions={
          <div className="cluster">
            {canAllot && open && !file.bed ? (
              <Button type="button" onClick={() => setDialog('give')}>
                {staffCopy.ipd.waiting.give}
              </Button>
            ) : null}
            {canAllot && open && file.bed ? (
              <Button type="button" onClick={() => setDialog('transfer')}>
                {copy.transfer}
              </Button>
            ) : null}
            {canEdit && open ? (
              <Button type="button" variant="outline" onClick={() => setDialog('edit')}>
                {copy.edit}
              </Button>
            ) : null}
            {canAdmin && open ? (
              <Button type="button" variant="outline" onClick={() => setDialog('time')}>
                {copy.correctTime}
              </Button>
            ) : null}
            {canAdmin && open ? (
              <Button type="button" variant="outline" onClick={() => setDialog('cancel')}>
                {copy.cancel}
              </Button>
            ) : null}
            {file.cancelled ? null : (
              <DirectPrintButton
                path={printPaths.admissionSlip(file.id)}
                label={copy.printSlip}
                variant="outline"
              />
            )}
          </div>
        }
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {file.cancelled ? (
        <Alert tone="warning">
          {fill(copy.cancelledBy, {
            name: file.cancelled.by,
            time: formatDateAndTime(file.cancelled.at),
            reason: file.cancelled.reason,
          })}
        </Alert>
      ) : null}

      <section className="form-card section-stack" aria-label={copy.title}>
        <div className="cluster">
          <Badge variant={open ? 'info' : 'neutral'}>{staffCopy.ipd.statuses[file.status]}</Badge>
          {file.mlc ? <Badge variant="warning">{copy.mlc}</Badge> : null}
        </div>
        <dl className="ipd-facts">
          {fact(copy.uhid, file.patient.uhid)}
          {fact(copy.ageSex, [age, genderLabel(file.patient.gender)].filter(Boolean).join(' / '))}
          {fact(copy.phone, file.patient.phone)}
          {fact(copy.consultant, file.consultantName)}
          {fact(copy.admitted, formatDateAndTime(file.admittedAt))}
          {file.recordedAdmittedAt ? (
            <div>
              <dd className="type-small text-muted-foreground">
                {fill(copy.recorded, { time: formatDateAndTime(file.recordedAdmittedAt) })}
              </dd>
            </div>
          ) : null}
          {fact(
            copy.bed,
            file.bed
              ? bedName(file.bed.wardName, file.bed.bedNo, file.bed.bedsInWard)
              : open
                ? copy.noBed
                : '',
          )}
          {file.cancelled
            ? null
            : fact(copy.discharge, open ? copy.notYet : staffCopy.ipd.statuses.DISCHARGED)}
        </dl>
      </section>

      <div className="settings-columns">
        <section className="form-card section-stack" aria-label={copy.details}>
          <h2 className="type-label-strong">{copy.details}</h2>
          <dl className="ipd-facts">
            {fact(copy.source, staffCopy.ipd.sources[file.source])}
            {fact(copy.reason, file.reason)}
            {fact(copy.referredBy, file.referredBy)}
            {fact(copy.insurance, file.insured ? copy.yes : copy.no)}
            {fact(copy.insurer, file.insurerName)}
            {fact(copy.policy, file.policyNumber)}
          </dl>
        </section>
        <section className="form-card section-stack" aria-label={copy.attender}>
          <h2 className="type-label-strong">{copy.attender}</h2>
          <dl className="ipd-facts">
            {fact(staffCopy.ipd.admit.attenderName, file.attender.name)}
            {fact(staffCopy.ipd.admit.relation, file.attender.relation)}
            {fact(staffCopy.ipd.admit.phone, file.attender.phone)}
            {fact(staffCopy.ipd.admit.address, file.attender.address)}
          </dl>
        </section>
      </div>

      {money ? (
        <MoneySection
          admissionId={admissionId}
          initial={money.initial}
          initialErrorCode={money.errorCode}
          canWrite={money.canWrite}
          canApprove={money.canApprove}
          changed={file}
        />
      ) : null}

      {file.history.length > 0 ? (
        <section className="form-card section-stack" aria-label={copy.history}>
          <h2 className="type-label-strong">{copy.history}</h2>
          <DataTable
            ariaLabel={copy.history}
            stackOnPhone
            rows={file.history}
            columns={[
              {
                id: 'bed',
                header: copy.bed,
                cell: (h) => bedName(h.wardName, h.bedNo, h.bedsInWard),
              },
              {
                id: 'category',
                header: staffCopy.ipd.picker.categories,
                cell: (h) => h.categoryName,
              },
              { id: 'from', header: copy.from, cell: (h) => formatDateAndTime(h.from) },
              {
                id: 'to',
                header: copy.to,
                cell: (h) => (h.to ? formatDateAndTime(h.to) : copy.now),
              },
              { id: 'why', header: copy.why, cell: (h) => h.reason ?? '' },
            ]}
          />
        </section>
      ) : null}

      {file.changes.length > 0 ? (
        <section className="form-card section-stack" aria-label={copy.changes}>
          <h2 className="type-label-strong">{copy.changes}</h2>
          <DataTable
            ariaLabel={copy.changes}
            stackOnPhone
            rows={file.changes}
            columns={[
              { id: 'at', header: copy.changedAt, cell: (c) => formatDateAndTime(c.at) },
              { id: 'by', header: copy.changedBy, cell: (c) => c.by },
              {
                id: 'what',
                header: copy.changed,
                cell: (c) => (
                  <ul>
                    {c.fields.map((f) => (
                      <li key={f.field}>{changeLine(f)}</li>
                    ))}
                  </ul>
                ),
              },
              { id: 'why', header: copy.why, cell: (c) => c.reason ?? '' },
            ]}
          />
        </section>
      ) : null}

      {dialog === 'edit' ? (
        <EditAdmissionDialog
          file={file}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'time' ? (
        <CorrectTimeDialog
          file={file}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'cancel' ? (
        <CancelAdmissionDialog
          file={file}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'give' ? (
        <GiveBedDialog
          admissionId={file.id}
          patientName={file.patient.name}
          gender={file.patient.gender}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'transfer' && file.bed ? (
        <TransferDialog
          fromBedId={file.bed.bedId}
          ipNumber={file.ipNumber}
          fromBed={bedName(file.bed.wardName, file.bed.bedNo, file.bed.bedsInWard)}
          since={file.history.find((h) => h.to === null)?.from ?? null}
          admissionId={file.id}
          patientName={file.patient.name}
          gender={file.patient.gender}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
    </div>
  );
}
