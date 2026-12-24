'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useBedChange } from '@/components/ipd/bed-dialogs';
import { IpdCard, KeyValues } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { InputField, SelectField } from '@/components/ui/field';
import { refusalOf, useFieldErrors } from '@/components/ui/field-errors';
import { Modal } from '@/components/ui/modal';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { dayInZone, dayMonth, hospitalTimeZone } from '@/lib/format-datetime';
import { ipdGet, ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors } from '@/lib/ipd/errors';
import type { IpdDoctor, Procedure, TallyEntry, TallyView } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { newIdempotencyKey } from '@/lib/opd/client';

const VISIT = 'VISIT';
/** As many entries as one signing takes. */
export const SIGN_AT_ONCE = 500;

/** A bed move of the stay, as the record names it. */
export type BedMove = { from: string; bed: string };

/** Where an entry stands: still to sign, signed, or taken back. */
type State = 'waiting' | 'signed' | 'takingBack' | 'takenBack';

function stateOf(entry: TallyEntry, byId: Map<string, TallyEntry>): State {
  const reversal = entry.reversedById ? byId.get(entry.reversedById) : undefined;
  if (reversal) return !entry.signed || reversal.signed ? 'takenBack' : 'takingBack';
  return entry.signed ? 'signed' : 'waiting';
}

type Row = {
  id: string;
  date: string;
  doctor: string;
  entries: TallyEntry[];
  bedChange: string;
};

/** One row for each day and doctor, newest first; a day with only a bed move has a row too. */
function rowsOf(entries: TallyEntry[], moves: BedMove[]): Row[] {
  const copy = staffCopy.ipd.tally;
  const bedOn = new Map<string, string[]>();
  moves.forEach((m, i) => {
    const date = dayInZone(new Date(m.from), hospitalTimeZone());
    const text = fill(i === 0 ? copy.admittedTo : copy.movedTo, { bed: m.bed });
    bedOn.set(date, [...(bedOn.get(date) ?? []), text]);
  });
  const rows = new Map<string, Row>();
  for (const e of entries.filter((x) => !x.reversesId)) {
    const key = `${e.date}|${e.doctorId}`;
    const row = rows.get(key) ?? {
      id: key,
      date: e.date,
      doctor: e.doctorName,
      entries: [],
      bedChange: '',
    };
    row.entries.push(e);
    rows.set(key, row);
  }
  for (const [date, moved] of bedOn) {
    const same = [...rows.values()].find((r) => r.date === date);
    if (same) same.bedChange = moved.join('. ');
    else
      rows.set(`${date}|`, {
        id: `${date}|`,
        date,
        doctor: '',
        entries: [],
        bedChange: moved.join('. '),
      });
  }
  return [...rows.values()].sort(
    (a, b) => b.date.localeCompare(a.date) || a.doctor.localeCompare(b.doctor),
  );
}

/** What an entry is, in words; with its amount for who may see money. */
function textOf(e: TallyEntry): string {
  const copy = staffCopy.ipd.tally;
  const amount = typeof e.amountPaise === 'number' ? formatPaise(e.amountPaise) : '';
  const what =
    e.kind === VISIT
      ? fill(e.quantity === 1 ? copy.visitOne : copy.visitMany, { n: String(e.quantity) })
      : `${e.itemName ?? ''}${e.quantity > 1 ? ` × ${e.quantity}` : ''}`;
  return amount ? fill(copy.priced, { name: what, price: amount }) : what;
}

/** Take an entry back with a reason; withoutDoctor is the Admin's way for a charged one. */
function ReverseEntryDialog({
  entry,
  withoutDoctor,
  onClose,
  onDone,
}: {
  entry: TallyEntry;
  withoutDoctor: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const copy = staffCopy.ipd.tally;
  const [reason, setReason] = useState('');
  const key = useRef(newIdempotencyKey());
  const lines = staffCopy.ipd.fieldErrors;
  const change = useBedChange(onDone, (refused) =>
    ipdFieldErrors(refused, { reason: ['reason', lines.reason] }),
  );
  const close = () => change.close(onClose);
  const title = fill(withoutDoctor ? copy.takeOffTitle : copy.reverseTitle, {
    what: textOf(entry),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(
      !reason.trim() && ['reason', staffCopy.ipd.money.needReason, lines.reason],
    );
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    const action = withoutDoctor ? 'take-back' : 'reverse';
    void change.send(`tally/${entry.id}/${action}`, { reason, idempotencyKey: key.current });
  }

  return (
    <Modal form title={title} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">{withoutDoctor ? copy.takeOffText : copy.reverseText}</p>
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
        <div className="settings-actions">
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving
              ? staffCopy.ipd.admit.saving
              : withoutDoctor
                ? copy.takeOff
                : copy.reverse}
          </Button>
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** The write-in line: date, what was done, by which doctor, how many times. */
function AddEntry({
  admissionId,
  view,
  defaultDoctorId,
  onAdded,
}: {
  admissionId: string;
  view: TallyView;
  defaultDoctorId: string;
  onAdded: () => void;
}) {
  const copy = staffCopy.ipd.tally;
  const [doctors, setDoctors] = useState<IpdDoctor[]>([]);
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [date, setDate] = useState(view.today);
  const [what, setWhat] = useState(VISIT);
  const [doctorId, setDoctorId] = useState(defaultDoctorId);
  const [times, setTimes] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const key = useRef(newIdempotencyKey());
  const fields = useFieldErrors();
  const lines = staffCopy.ipd.fieldErrors;

  useEffect(() => {
    let alive = true;
    void ipdGet<{ items: IpdDoctor[] }>('doctors').then((r) => {
      if (alive && r.ok) setDoctors(r.data.items);
    });
    void ipdGet<{ items: Procedure[] }>('procedures').then((r) => {
      if (alive && r.ok) setProcedures(r.data.items);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const quantity = /^\d{1,4}$/.test(times) ? Number(times) : 0;
    const refusal = refusalOf(
      !date && ['date', copy.needDate, lines.date],
      !doctorId && ['doctorId', copy.needDoctor, lines.doctor],
      (quantity < 1 || quantity > 1000) && ['times', copy.needTimes, lines.times],
    );
    if (refusal) {
      setError(refusal.message);
      fields.show(refusal.fields);
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    fields.show({});
    const result = await ipdSend('POST', `admissions/${admissionId}/tally`, {
      date,
      kind: what === VISIT ? VISIT : 'PROCEDURE',
      doctorId,
      quantity,
      ...(what === VISIT ? {} : { chargeItemId: what }),
      idempotencyKey: key.current,
    });
    busy.current = false;
    setSaving(false);
    if (result.ok) {
      key.current = newIdempotencyKey();
      setWhat(VISIT);
      setTimes('1');
      onAdded();
      return;
    }
    // this key was saved with other values: the next send needs its own, and the record shows what is there
    const saved = result.reason === 'REQUEST_KEY_REUSED';
    if (saved) key.current = newIdempotencyKey();
    setError(saved ? copy.earlierSaved : ipdErrorMessage(result));
    fields.show(
      ipdFieldErrors(result, {
        date: ['date', lines.date],
        doctorId: ['doctorId', lines.doctor],
        chargeItemId: ['what', staffCopy.ipd.errors.reasons.CHOICE_INVALID!],
        quantity: ['times', lines.times],
      }),
    );
    // no reply may follow a saved entry: read the record (the key stays, so the same entry is not written twice)
    if (saved || result.status === 0 || result.status >= 500) onAdded();
  }

  return (
    <IpdCard title={copy.addTitle} hint={copy.addHint}>
      <form ref={fields.box} className="section-stack" noValidate onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="form-grid">
          <DateTimePicker
            label={copy.date}
            value={date}
            min={view.admittedOn}
            max={view.today}
            error={fields.errors.date}
            onChange={(value) => {
              fields.clear('date');
              setDate(value);
            }}
          />
          <SelectField
            label={copy.what}
            value={what}
            error={fields.errors.what}
            onChange={(e) => {
              fields.clear('what');
              setWhat(e.target.value);
            }}
          >
            <option value={VISIT}>{copy.visit}</option>
            {procedures.map((p) => (
              <option key={p.id} value={p.id}>
                {p.pricePaise === undefined
                  ? p.name
                  : fill(copy.priced, { name: p.name, price: formatPaise(p.pricePaise) })}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={copy.doneBy}
            value={doctorId}
            error={fields.errors.doctorId}
            onChange={(e) => {
              fields.clear('doctorId');
              setDoctorId(e.target.value);
            }}
          >
            <option value="">{copy.chooseDoctor}</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
          <InputField
            label={copy.times}
            inputMode="numeric"
            value={times}
            error={fields.errors.times}
            onChange={(e) => {
              fields.clear('times');
              setTimes(e.target.value);
            }}
          />
        </div>
        <div>
          <Button type="submit" disabled={saving} className="touch-target">
            {saving ? staffCopy.ipd.admit.saving : copy.add}
          </Button>
        </div>
      </form>
    </IpdCard>
  );
}

/** The Billing tally tab of a patient file. */
export function TallySection({
  admissionId,
  canWrite,
  canSign,
  moves,
  defaultDoctorId = '',
  onChanged,
}: {
  admissionId: string;
  /** ipd.tally.write */
  canWrite: boolean;
  /** ipd.tally.sign */
  canSign: boolean;
  moves: BedMove[];
  defaultDoctorId?: string;
  /** Something was written or signed: the account behind the other tabs changed. */
  onChanged: () => void;
}) {
  const copy = staffCopy.ipd.tally;
  const [view, setView] = useState<TallyView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [dialog, setDialog] = useState<{ entry: TallyEntry; withoutDoctor: boolean } | null>(null);
  const busy = useRef(false);

  const load = useCallback(async () => {
    const result = await ipdGet<TallyView>(`admissions/${admissionId}/tally`);
    if (result.ok) {
      setView(result.data);
      setLoadError(null);
    } else {
      setLoadError(ipdErrorMessage(result));
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function changed() {
    setDialog(null);
    await load();
    onChanged();
  }

  async function sign(entryIds: string[]) {
    if (busy.current) return;
    busy.current = true;
    setSigning(true);
    setError(null);
    const result = await ipdSend('POST', 'tally/sign', {
      entryIds: entryIds.slice(0, SIGN_AT_ONCE),
    });
    busy.current = false;
    setSigning(false);
    if (result.ok) await changed();
    else {
      setError(ipdErrorMessage(result));
      await load();
    }
  }

  if (!view) {
    return (
      <IpdCard title={copy.tab}>
        {loadError ? (
          <Alert tone="danger">{loadError}</Alert>
        ) : (
          <p className="type-label">{staffCopy.kit.loading}</p>
        )}
      </IpdCard>
    );
  }

  const byId = new Map(view.entries.map((e) => [e.id, e]));
  const rows = rowsOf(view.entries, moves);
  const money = view.entries.some((e) => e.amountPaise !== undefined);
  const counted = (row: Row) => row.entries.filter((e) => stateOf(e, byId) !== 'takenBack');
  const originals = view.entries.filter((e) => !e.reversesId);
  const signedOf = (kind: string) =>
    originals.filter((e) => e.kind === kind && ['signed', 'takingBack'].includes(stateOf(e, byId)));
  const total = (list: TallyEntry[]) =>
    list.reduce((sum, e) => sum + (typeof e.amountPaise === 'number' ? e.amountPaise : 0), 0);
  // taking a charge off is signed on its own, never by a "sign all"
  // what goes beside the record: signing for the doctor, the sums for who sees money
  const side = canSign || money;
  const signable = view.entries.filter((e) => e.canSign && !e.reversesId);
  const takeBacks = view.entries.filter((e) => e.canSign && e.reversesId);
  const oldest = signable.map((e) => e.date).sort()[0];

  const line = (e: TallyEntry) => {
    const state = stateOf(e, byId);
    const reversal = e.reversedById ? byId.get(e.reversedById) : undefined;
    return (
      <span key={e.id} className="cluster">
        {state === 'takenBack' ? (
          <span className="type-small text-muted-foreground">
            <s>{textOf(e)}</s>{' '}
            {reversal?.signed?.byAdmin
              ? fill(copy.takenOff, {
                  name: reversal.signed.by,
                  reason: reversal.signed.reason ?? '',
                })
              : fill(copy.takenBack, { reason: reversal?.reason ?? '' })}
          </span>
        ) : (
          <span>{textOf(e)}</span>
        )}
        {state === 'takingBack' ? (
          <span className="type-small text-muted-foreground">{copy.reversalWaiting}</span>
        ) : null}
        {canWrite && view.open && !e.reversedById ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={fill(copy.reverseTitle, { what: textOf(e) })}
            onClick={() => setDialog({ entry: e, withoutDoctor: false })}
          >
            {copy.reverse}
          </Button>
        ) : null}
        {e.canTakeBack ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={fill(copy.takeOffTitle, { what: textOf(e) })}
            onClick={() => setDialog({ entry: e, withoutDoctor: true })}
          >
            {copy.takeOff}
          </Button>
        ) : null}
      </span>
    );
  };
  const cell = (row: Row, kind: string) => (
    <div className="stack-tight">{row.entries.filter((e) => e.kind === kind).map(line)}</div>
  );

  return (
    <div className="section-stack">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className={side ? 'ipd-with-column' : 'section-stack'}>
        <div className="ipd-side">
          {canWrite && view.open ? (
            <AddEntry
              admissionId={admissionId}
              view={view}
              defaultDoctorId={defaultDoctorId}
              onAdded={() => void changed()}
            />
          ) : null}
          <IpdCard title={copy.record}>
            {rows.length === 0 ? (
              <p className="type-label">{copy.noEntries}</p>
            ) : (
              <DataTable<Row>
                ariaLabel={copy.record}
                stackOnPhone
                rows={rows}
                columns={[
                  { id: 'date', header: copy.date, nowrap: true, cell: (r) => dayMonth(r.date) },
                  { id: 'visits', header: copy.visits, cell: (r) => cell(r, VISIT) },
                  { id: 'procedures', header: copy.procedures, cell: (r) => cell(r, 'PROCEDURE') },
                  {
                    id: 'bed',
                    header: copy.bedChange,
                    labelOnPhone: true,
                    cell: (r) => r.bedChange || copy.none,
                  },
                  {
                    id: 'doctor',
                    header: copy.doctor,
                    cell: (r) => {
                      const live = counted(r);
                      if (live.length === 0) return r.doctor;
                      const done = live.every((e) => stateOf(e, byId) === 'signed');
                      return (
                        <div className="stack-tight">
                          <span>{r.doctor}</span>
                          <Badge variant={done ? 'success' : 'warning'}>
                            {done ? copy.signed : copy.waiting}
                          </Badge>
                        </div>
                      );
                    },
                  },
                  ...(money
                    ? [
                        {
                          id: 'total',
                          header: copy.dayTotal,
                          labelOnPhone: true,
                          align: 'end' as const,
                          cell: (r: Row) =>
                            r.entries.length > 0 ? formatPaise(total(counted(r))) : '',
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </IpdCard>
          <IpdCard title={copy.howTitle}>
            <p className="type-small">{copy.how}</p>
          </IpdCard>
        </div>

        <div className="ipd-side" hidden={!side}>
          {canSign ? (
            <IpdCard title={copy.signTitle} hint={copy.signHint}>
              {signable.length === 0 || !oldest ? (
                takeBacks.length === 0 ? (
                  <p className="type-label">{copy.nothingToSign}</p>
                ) : null
              ) : (
                <div className="stack-tight">
                  <Button
                    type="button"
                    disabled={signing}
                    className="touch-target"
                    onClick={() =>
                      void sign(signable.filter((e) => e.date === oldest).map((e) => e.id))
                    }
                  >
                    {fill(copy.signDay, { date: dayMonth(oldest) })}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={signing}
                    className="touch-target"
                    onClick={() => void sign(signable.map((e) => e.id))}
                  >
                    {copy.signAll}
                  </Button>
                </div>
              )}
            </IpdCard>
          ) : null}
          {canSign && takeBacks.length > 0 ? (
            <IpdCard title={copy.takeBacksTitle} hint={copy.takeBacksHint}>
              <ul className="row-list">
                {takeBacks.map((e) => (
                  <li key={e.id} className="stack-tight">
                    <span className="type-small">
                      {fill(copy.takeBackLine, {
                        what: `${dayMonth(e.date)} ${textOf(byId.get(e.reversesId!) ?? e)}`,
                        reason: e.reason ?? '',
                      })}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={signing}
                      onClick={() => void sign([e.id])}
                    >
                      {copy.signTakeBack}
                    </Button>
                  </li>
                ))}
              </ul>
            </IpdCard>
          ) : null}
          {money ? (
            <IpdCard title={copy.soFar}>
              <KeyValues
                rows={[
                  [copy.visitsSigned, formatPaise(total(signedOf(VISIT)))],
                  [copy.proceduresSigned, formatPaise(total(signedOf('PROCEDURE')))],
                  [
                    copy.waitingAmount,
                    formatPaise(total(originals.filter((e) => stateOf(e, byId) === 'waiting'))),
                  ],
                ]}
              />
            </IpdCard>
          ) : null}
        </div>
      </div>
      {dialog ? (
        <ReverseEntryDialog
          entry={dialog.entry}
          withoutDoctor={dialog.withoutDoctor}
          onClose={() => setDialog(null)}
          onDone={() => void changed()}
        />
      ) : null}
    </div>
  );
}
