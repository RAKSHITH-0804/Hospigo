'use client';

import { useRef, useState, type FormEvent } from 'react';
import { BedPicker, rateText, type ChosenBed } from '@/components/ipd/bed-picker';
import { useRoomRates } from '@/components/ipd/room-rates';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { staffCopy } from '@/config/staff-copy';
import { dayInZone, formatDate, hospitalLocalToIso, hospitalTimeZone } from '@/lib/format-datetime';
import { ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import { fill } from '@/lib/opd/clinical-format';

/**
 * One change sent once; a refusal stays in the window (and the free beds are read again). `onDone` gets what
 * the change made when it succeeded, and nothing when the window is only closed.
 */
export function useBedChange(onDone: (made?: { id: string }) => void) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const busy = useRef(false);
  const refused = useRef(false);

  async function send(path: string, body: object, method: 'POST' | 'PUT' = 'POST') {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    const result = await ipdSend(method, path, body);
    busy.current = false;
    setSaving(false);
    if (result.ok) {
      onDone(result.data);
      return;
    }
    refused.current = true;
    setError(ipdErrorMessage(result));
    setReloadKey((k) => k + 1);
  }

  /** Closing after a refusal reads the page again: what it showed was out of date. */
  const close = (onClose: () => void) => {
    if (!busy.current) (refused.current ? onDone : onClose)();
  };

  return { error, setError, saving, reloadKey, send, close };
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
  const change = useBedChange(onDone);
  const close = () => change.close(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!bedId) {
      change.setError(staffCopy.ipd.admit.needBed);
      return;
    }
    void change.send(`admissions/${admissionId}/bed`, { bedId });
  }

  return (
    <Modal
      form
      title={fill(staffCopy.ipd.waiting.giveTitle, { name: patientName })}
      onClose={close}
    >
      <form className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <BedPicker gender={gender} value={bedId} onChange={setBedId} reloadKey={change.reloadKey} />
        <div className="settings-actions">
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving ? staffCopy.ipd.admit.saving : staffCopy.ipd.waiting.give}
          </Button>
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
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
  const change = useBedChange(onDone);
  const close = () => change.close(onClose);
  // the day the new room counts from: the one typed, else today on the hospital clock
  const day = formatDate(at ? at.slice(0, 10) : dayInZone(new Date(), hospitalTimeZone()));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!bedId) {
      change.setError(staffCopy.ipd.picker.choose);
      return;
    }
    if (!reason.trim()) {
      change.setError(copy.needReason);
      return;
    }
    if (half.current) {
      change.setError(staffCopy.ipd.admit.halfTime);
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
    <Modal form title={copy.transferTitle} onClose={close}>
      <form className="section-stack" noValidate onSubmit={submit}>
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
          onChange={setBedId}
          onChosen={setChosen}
          reloadKey={change.reloadKey}
          rates={roomRates.byCategory}
        />
        {roomRates.failed ? (
          <p className="type-small text-muted-foreground">{staffCopy.ipd.picker.ratesFailed}</p>
        ) : null}
        <InputField
          label={copy.transferAt}
          type="datetime-local"
          value={at}
          onChange={(e) => {
            // a date without its time gives an empty value: never read that as "now"
            half.current = e.target.validity.badInput;
            setAt(e.target.value);
          }}
        />
        <InputField
          label={copy.transferReason}
          value={reason}
          maxLength={160}
          onChange={(e) => setReason(e.target.value)}
        />
        <Alert tone="warning">{fill(copy.transferNote, { date: day, bed: fromBed })}</Alert>
        <div className="settings-actions">
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving ? staffCopy.ipd.admit.saving : copy.move}
          </Button>
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
