'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AdmissionFields,
  AttenderFields,
  detailFieldMap,
  detailsBody,
  outsideRefusals,
  type DetailsForm,
} from '@/components/ipd/admission-fields';
import { useBedChange as useDialogSave } from '@/components/ipd/bed-dialogs';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { refusalOf } from '@/components/ui/field-errors';
import { Modal } from '@/components/ui/modal';
import { staffCopy } from '@/config/staff-copy';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { hospitalTodayIso } from '@/lib/dates/calendar';
import { hospitalLocalToIso } from '@/lib/format-datetime';
import { ipdGet } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors } from '@/lib/ipd/errors';
import type { AdmissionFile, IpdDoctor } from '@/lib/ipd/types';
import { newIdempotencyKey } from '@/lib/opd/client';
import { fill } from '@/lib/opd/clinical-format';

type Props = { file: AdmissionFile; onClose: () => void; onDone: () => void };

const formOf = (file: AdmissionFile): DetailsForm => ({
  source: file.source,
  consultantId: file.consultantId,
  reason: file.reason,
  referredBy: file.referredBy ?? '',
  mlc: file.mlc,
  insured: file.insured,
  insurerName: file.insurerName ?? '',
  policyNumber: file.policyNumber ?? '',
  attenderName: file.attender.name ?? '',
  attenderRelation: file.attender.relation ?? '',
  attenderPhone: file.attender.phone ?? '',
  attenderAddress: file.attender.address ?? '',
  outsideName: '',
  outsidePhone: '',
  outsideRegistration: '',
});

function Actions({
  saving,
  label,
  close,
  dismiss = staffCopy.ipd.setup.cancel,
}: {
  saving: boolean;
  label: string;
  close: () => void;
  dismiss?: string;
}) {
  return (
    <div className="settings-actions ipd-dialog-foot">
      <Button type="button" variant="outline" disabled={saving} onClick={close}>
        {dismiss}
      </Button>
      <Button type="submit" disabled={saving} className="touch-target">
        {saving ? staffCopy.ipd.admit.saving : label}
      </Button>
    </div>
  );
}

/** Correct what was typed at admission. */
export function EditAdmissionDialog({ file, onClose, onDone }: Props) {
  const copy = staffCopy.ipd.file;
  const [form, setForm] = useState(() => formOf(file));
  const [doctors, setDoctors] = useState<IpdDoctor[] | null>(null);
  const change = useDialogSave(onDone, (result) => ipdFieldErrors(result, detailFieldMap()));
  const close = () => change.close(onClose);
  const { setError } = change;
  const lines = staffCopy.ipd.fieldErrors;

  useEffect(() => {
    void ipdGet<{ items: IpdDoctor[] }>('doctors').then((result) => {
      if (result.ok) setDoctors(result.data.items);
      else setError(ipdErrorMessage(result));
    });
  }, [setError]);

  // the doctor on the admission stays selectable after leaving the branch
  const current = { id: file.consultantId, name: file.consultantName, department: null };
  const choices = doctors?.some((d) => d.id === file.consultantId)
    ? doctors
    : [current, ...(doctors ?? [])];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(
      !form.consultantId && ['consultantId', staffCopy.ipd.admit.needDoctor, lines.consultant],
      ...outsideRefusals(form),
      !form.reason.trim() && ['reason', staffCopy.ipd.admit.needReason, lines.reason],
    );
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    const body = { ...detailsBody(form), version: file.version };
    void change.send(`admissions/${file.id}/details`, body, 'PUT');
  }

  const patch = (next: Partial<DetailsForm>) => {
    change.fields.clear(...Object.keys(next));
    setForm((f) => ({ ...f, ...next }));
  };

  return (
    <Modal wide form title={fill(copy.editTitle, { name: file.patient.name })} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <AdmissionFields
          value={form}
          onChange={patch}
          disabled={change.saving}
          doctors={choices}
          errors={change.fields.errors}
          billingFixed
        />
        <h3 className="type-label-strong">{copy.attender}</h3>
        <AttenderFields
          value={form}
          onChange={patch}
          disabled={change.saving}
          errors={change.fields.errors}
        />
        <Actions saving={change.saving} label={staffCopy.ipd.setup.save} close={close} />
      </form>
    </Modal>
  );
}

/** Change the billing type after admission, with why. */
export function BillingTypeDialog({ file, onClose, onDone }: Props) {
  const copy = staffCopy.ipd.billingChange;
  const admit = staffCopy.ipd.admit;
  const [insured, setInsured] = useState(!file.insured);
  const [insurerName, setInsurerName] = useState(file.insurerName ?? '');
  const [policyNumber, setPolicyNumber] = useState(file.policyNumber ?? '');
  const [reason, setReason] = useState('');
  const lines = staffCopy.ipd.fieldErrors;
  const change = useDialogSave(onDone, (result) =>
    ipdFieldErrors(result, { reason: ['reason', lines.reason] }),
  );
  const close = () => change.close(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(
      insured === file.insured && ['insured', copy.needChange, copy.needChange],
      !reason.trim() && ['reason', copy.needReason, lines.reason],
    );
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    void change.send(`admissions/${file.id}/billing`, {
      version: file.version,
      insured,
      insurerName,
      policyNumber,
      reason,
    });
  }

  return (
    <Modal form size="small" title={fill(copy.title, { name: file.patient.name })} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">{copy.hint}</p>
        <div role="group" aria-label={admit.billing} className="chip-row">
          {[false, true].map((value) => (
            <Button
              key={String(value)}
              type="button"
              variant={insured === value ? 'default' : 'outline'}
              aria-pressed={insured === value}
              disabled={change.saving}
              onClick={() => setInsured(value)}
            >
              {value ? admit.insurance : admit.selfPay}
            </Button>
          ))}
        </div>
        {insured ? (
          <div className="form-grid">
            <InputField
              label={admit.insurer}
              value={insurerName}
              maxLength={80}
              onChange={(e) => setInsurerName(e.target.value)}
            />
            <InputField
              label={admit.policy}
              value={policyNumber}
              maxLength={40}
              onChange={(e) => setPolicyNumber(e.target.value)}
            />
          </div>
        ) : null}
        <InputField
          label={copy.reason}
          value={reason}
          maxLength={160}
          error={change.fields.errors.reason}
          onChange={(e) => {
            change.fields.clear('reason');
            setReason(e.target.value);
          }}
        />
        <Actions saving={change.saving} label={staffCopy.ipd.setup.save} close={close} />
      </form>
    </Modal>
  );
}

/** Say when the patient was really admitted, with why. */
export function CorrectTimeDialog({ file, onClose, onDone }: Props) {
  const copy = staffCopy.ipd.file;
  const [at, setAt] = useState('');
  const [reason, setReason] = useState('');
  const lines = staffCopy.ipd.fieldErrors;
  const change = useDialogSave(onDone, (result) =>
    ipdFieldErrors(result, { at: ['at', lines.dateTime], reason: ['reason', lines.reason] }),
  );
  const close = () => change.close(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const when = hospitalLocalToIso(at);
    const refusal = refusalOf(
      !when && ['at', copy.needTime, lines.dateTime],
      !reason.trim() && ['reason', copy.needCorrectReason, lines.reason],
    );
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    void change.send(`admissions/${file.id}/admitted-time`, {
      at: when,
      reason,
      version: file.version,
    });
  }

  return (
    <Modal
      form
      size="small"
      title={fill(copy.correctTitle, { name: file.patient.name })}
      onClose={close}
    >
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <DateTimePicker
          label={copy.correctAt}
          withTime
          max={hospitalTodayIso()}
          value={at}
          error={change.fields.errors.at}
          onChange={(value) => {
            change.fields.clear('at');
            setAt(value);
          }}
        />
        <InputField
          label={copy.correctReason}
          value={reason}
          maxLength={160}
          error={change.fields.errors.reason}
          onChange={(e) => {
            change.fields.clear('reason');
            setReason(e.target.value);
          }}
        />
        <Actions saving={change.saving} label={staffCopy.ipd.setup.save} close={close} />
      </form>
    </Modal>
  );
}

/** Who may admit but not cancel asks an Admin; one key, so a second press makes no second request. */
export function AskCancelDialog({ file, onClose, onDone }: Props) {
  const copy = staffCopy.ipd.file;
  const [reason, setReason] = useState('');
  const key = useRef(newIdempotencyKey());
  const lines = staffCopy.ipd.fieldErrors;
  const change = useDialogSave(onDone, (result) =>
    ipdFieldErrors(result, { reason: ['reason', lines.reason] }),
  );
  const close = () => change.close(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(!reason.trim() && ['reason', copy.needCancelReason, lines.reason]);
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    void change.send(`admissions/${file.id}/cancellation-requests`, {
      reason,
      idempotencyKey: key.current,
    });
  }

  return (
    <Modal
      size="small"
      form
      title={fill(copy.askCancelTitle, { name: file.patient.name })}
      onClose={close}
    >
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">{copy.askCancelText}</p>
        <InputField
          label={copy.cancelReason}
          value={reason}
          maxLength={160}
          error={change.fields.errors.reason}
          onChange={(e) => {
            change.fields.clear('reason');
            setReason(e.target.value);
          }}
        />
        <Actions
          saving={change.saving}
          label={copy.askCancelSubmit}
          close={close}
          dismiss={copy.keep}
        />
      </form>
    </Modal>
  );
}

/** "Admitted in error": asks why, and says what stays. */
export function CancelAdmissionDialog({ file, onClose, onDone }: Props) {
  const copy = staffCopy.ipd.file;
  const [reason, setReason] = useState('');
  const lines = staffCopy.ipd.fieldErrors;
  const change = useDialogSave(onDone, (result) =>
    ipdFieldErrors(result, { reason: ['reason', lines.reason] }),
  );
  const close = () => change.close(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(!reason.trim() && ['reason', copy.needCancelReason, lines.reason]);
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    void change.send(`admissions/${file.id}/cancel`, { reason });
  }

  return (
    <Modal
      size="small"
      form
      title={fill(copy.cancelTitle, { name: file.patient.name })}
      onClose={close}
    >
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">{copy.cancelText}</p>
        <InputField
          label={copy.cancelReason}
          value={reason}
          maxLength={160}
          error={change.fields.errors.reason}
          onChange={(e) => {
            change.fields.clear('reason');
            setReason(e.target.value);
          }}
        />
        <Actions
          saving={change.saving}
          label={copy.cancelConfirm}
          close={close}
          dismiss={copy.keep}
        />
      </form>
    </Modal>
  );
}
