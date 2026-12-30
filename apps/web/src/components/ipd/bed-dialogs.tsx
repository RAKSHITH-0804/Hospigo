'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BedPicker, rateText, type ChosenBed } from '@/components/ipd/bed-picker';
import { useRoomRates } from '@/components/ipd/room-rates';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { InputField } from '@/components/ui/field';
import {
  oneMessage,
  refusalOf,
  useFieldErrors,
  type FieldErrors,
  type Refusal,
} from '@/components/ui/field-errors';
import { Modal } from '@/components/ui/modal';
import { staffCopy } from '@/config/staff-copy';
import { hospitalTodayIso } from '@/lib/dates/calendar';
import { dayInZone, formatDate, hospitalLocalToIso, hospitalTimeZone } from '@/lib/format-datetime';
import { ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors, type ConflictMap } from '@/lib/ipd/errors';
import { fill } from '@/lib/opd/clinical-format';
import type { PatientsApiError } from '@/lib/patients/client';

/** The conflicts that are about the chosen bed. */
export function bedConflicts(): ConflictMap {
  const line = staffCopy.ipd.fieldErrors.otherBed;
  return {
    BED_TAKEN: ['bed', line],
    BED_SWITCHED_OFF: ['bed', line],
    BED_BEING_CLEANED: ['bed', line],
    BED_NOT_FREE_THEN: ['bed', line],
    MALE_ONLY_WARD: ['bed', line],
    FEMALE_ONLY_WARD: ['bed', line],
    SAME_BED: ['bed', line],
  };
}

/**
 * One change sent once; a refusal stays in the window (and the free beds are read again). `onDone` gets what
 * the change made when it succeeded, and nothing when the window is only closed. `fieldsOf` says which box a
 * refusal of the API is about; `fields.box` goes on the form.
 */
export function useBedChange(
  onDone: (made?: { id: string }) => void,
  fieldsOf?: (refused: PatientsApiError) => FieldErrors,
) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const busy = useRef(false);
  const refused = useRef(false);
  const fields = useFieldErrors();

  // a box that is not on screen cannot say it: then the top says it after all
  const onBox = useRef<string | null>(null);
  useEffect(() => {
    const message = onBox.current;
    if (!message) return;
    onBox.current = null;
    if (!fields.box.current?.querySelector('[aria-invalid="true"]')) setError(message);
  });

  /** Show a refusal once (see oneMessage). */
  const say = (marked: FieldErrors, message: string, whole = false) => {
    const once = oneMessage(marked, message, whole);
    onBox.current = once.banner === null ? message : null;
    setError(once.banner);
    fields.show(once.fields);
  };

  /** A check before sending failed. */
  const refuse = (refusal: Refusal) => say(refusal.fields, refusal.message);

  async function send(path: string, body: object, method: 'POST' | 'PUT' = 'POST') {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    fields.show({});
    const result = await ipdSend(method, path, body);
    busy.current = false;
    setSaving(false);
    if (result.ok) {
      onDone(result.data);
      return;
    }
    refused.current = true;
    // a clash says more than "choose another": its box takes the whole sentence
    say(fieldsOf?.(result) ?? {}, ipdErrorMessage(result), result.code === 'IPD_CONFLICT');
    setReloadKey((k) => k + 1);
  }

  /** Closing after a refusal reads the page again: what it showed was out of date. */
  const close = (onClose: () => void) => {
    if (!busy.current) (refused.current ? onDone : onClose)();
  };

  return { error, setError, saving, reloadKey, send, close, refuse, fields };
}

type Props = {
  admissionId: string;
  patientName: string;
  gender: string | null;
  onClose: () => void;
  onDone: () => void;
};

/** Give a bed to a patient on the waiting list. */
export function GiveBedDialog({ admissionId, patientName, gender, onClose, onDone }: Props) {
  const [bedId, setBedId] = useState('');
  const lines = staffCopy.ipd.fieldErrors;
  const change = useBedChange(onDone, (result) =>
    ipdFieldErrors(result, { bedId: ['bed', lines.bed] }, bedConflicts()),
  );
  const close = () => change.close(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(!bedId && ['bed', staffCopy.ipd.admit.needBed, lines.bed]);
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    void change.send(`admissions/${admissionId}/bed`, { bedId });
  }

  return (
    <Modal
      wide
      form
      title={fill(staffCopy.ipd.waiting.giveTitle, { name: patientName })}
      onClose={close}
    >
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <BedPicker
          gender={gender}
          value={bedId}
          error={change.fields.errors.bed}
          onChange={(id) => {
            // the picker takes a bed away by itself after a refusal: the line stays until another is chosen
            if (id) change.fields.clear('bed');
            setBedId(id);
          }}
          reloadKey={change.reloadKey}
        />
        <div className="settings-actions ipd-dialog-foot">
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving ? staffCopy.ipd.admit.saving : staffCopy.ipd.waiting.give}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** The rate in force today, said so: a transfer typed for an earlier day is charged at that day's rate. */
function todayRate(paise: number | null): string {
  const text = rateText(paise);
  return paise === null ? text : fill(staffCopy.ipd.picker.todayRate, { rate: text });
}

/** Move a patient to another bed, with when and why. */
export function TransferDialog({
  admissionId,
  patientName,
  gender,
  fromBedId,
  ipNumber,
  fromBed,
  fromCategory,
  since,
  onClose,
  onDone,
}: Props & {
  fromBedId: string;
  ipNumber: string;
  /** The name of the bed the patient is in, and since when. */
  fromBed: string;
  fromCategory: string;
  since: string | null;
}) {
  const copy = staffCopy.ipd.file;
  const [bedId, setBedId] = useState('');
  const [chosen, setChosen] = useState<ChosenBed | null>(null);
  const roomRates = useRoomRates();
  // the bed the patient is in belongs to the category of that name
  const nowRate = roomRates.items.find((r) => r.name === fromCategory)?.ratePaise;
  const [at, setAt] = useState('');
  const [reason, setReason] = useState('');
  const half = useRef(false);
  const lines = staffCopy.ipd.fieldErrors;
  const change = useBedChange(onDone, (result) =>
    ipdFieldErrors(
      result,
      { bedId: ['bed', lines.bed], at: ['at', lines.dateTime], reason: ['reason', lines.reason] },
      bedConflicts(),
    ),
  );
  const close = () => change.close(onClose);
  // the day the new room counts from: the one typed, else today on the hospital clock
  const day = formatDate(at ? at.slice(0, 10) : dayInZone(new Date(), hospitalTimeZone()));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(
      !bedId && ['bed', staffCopy.ipd.picker.choose, lines.bed],
      !reason.trim() && ['reason', copy.needReason, lines.reason],
      half.current && ['at', staffCopy.ipd.admit.halfTime, staffCopy.ipd.admit.halfTime],
    );
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    const when = hospitalLocalToIso(at);
    void change.send(`admissions/${admissionId}/transfer`, {
      bedId,
      fromBedId,
      reason,
      ...(when ? { at: when } : {}),
    });
  }

  return (
    <Modal wide form title={copy.transferTitle} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        <p className="type-small text-muted-foreground">
          {fill(copy.transferWho, { name: patientName, ip: ipNumber })}
        </p>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <div className="form-grid">
          <div className="ipd-bed">
            <span className="type-small text-muted-foreground">{copy.nowIn}</span>
            <strong className="type-label-strong">{fromBed}</strong>
            <span className="type-small">
              {[
                nowRate === undefined ? '' : todayRate(nowRate),
                since ? fill(copy.since, { date: formatDate(since) }) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <div className="ipd-bed ipd-picked" role="status">
            <span className="type-small text-muted-foreground">{copy.movingTo}</span>
            <strong className="type-label-strong">
              {chosen && bedId
                ? `${chosen.category}, ${chosen.bed}`
                : staffCopy.ipd.picker.chooseBed}
            </strong>
            <span className="type-small">
              {[
                chosen && bedId && chosen.ratePaise !== undefined
                  ? todayRate(chosen.ratePaise)
                  : '',
                fill(copy.fromDate, { date: day }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        </div>
        <BedPicker
          variant="select"
          gender={gender}
          value={bedId}
          error={change.fields.errors.bed}
          onChange={(id) => {
            if (id) change.fields.clear('bed');
            setBedId(id);
          }}
          onChosen={setChosen}
          reloadKey={change.reloadKey}
          rates={roomRates.byCategory}
        />
        {roomRates.failed ? (
          <p className="type-small text-muted-foreground">{staffCopy.ipd.picker.ratesFailed}</p>
        ) : null}
        <DateTimePicker
          label={copy.transferAt}
          withTime
          max={hospitalTodayIso()}
          value={at}
          error={change.fields.errors.at}
          onChange={(value, invalid) => {
            // a half typed box gives an empty value: never read that as "now"
            half.current = invalid;
            change.fields.clear('at');
            setAt(value);
          }}
        />
        <InputField
          label={copy.transferReason}
          value={reason}
          maxLength={160}
          error={change.fields.errors.reason}
          onChange={(e) => {
            change.fields.clear('reason');
            setReason(e.target.value);
          }}
        />
        <Alert tone="warning">{fill(copy.transferNote, { date: day, bed: fromBed })}</Alert>
        <div className="settings-actions ipd-dialog-foot">
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving ? staffCopy.ipd.admit.saving : copy.move}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
