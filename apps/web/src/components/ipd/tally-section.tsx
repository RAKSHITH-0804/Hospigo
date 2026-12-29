'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useBedChange } from '@/components/ipd/bed-dialogs';
import { IpdCard, KeyValues } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { InputField } from '@/components/ui/field';
import { refusalOf, useFieldErrors } from '@/components/ui/field-errors';
import { Modal } from '@/components/ui/modal';
import { SearchSelect, type SearchOption } from '@/components/ui/search-select';
import { formatPaise, parseRupeesToPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { dayInZone, dayMonth, hospitalTimeZone } from '@/lib/format-datetime';
import { ipdGet, ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors } from '@/lib/ipd/errors';
import type { IpdDoctor, Procedure, TallyEntry, TallyView } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { newIdempotencyKey } from '@/lib/opd/client';
import { cn } from '@/lib/utils';

const VISIT = 'VISIT';
/** The headings the priced items are picked under, in the order shown. */
const ITEM_GROUPS = [['PROCEDURE', 'groupProcedures']] as const;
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

type Day = { date: string; moved: string; entries: TallyEntry[] };

/** The record by day, newest first, entries as they were written; a day with only a bed move shows too. */
function daysOf(entries: TallyEntry[], moves: BedMove[]): Day[] {
  const copy = staffCopy.ipd.tally;
  const days = new Map<string, Day>();
  const dayOn = (date: string) => {
    const day = days.get(date) ?? { date, moved: '', entries: [] };
    days.set(date, day);
    return day;
  };
  moves.forEach((m, i) => {
    const day = dayOn(dayInZone(new Date(m.from), hospitalTimeZone()));
    const text = fill(i === 0 ? copy.admittedTo : copy.movedTo, { bed: m.bed });
    day.moved = day.moved ? `${day.moved}. ${text}` : text;
  });
  for (const e of entries.filter((x) => !x.reversesId)) dayOn(e.date).entries.push(e);
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** What an entry is, in words. */
function nameOf(e: TallyEntry): string {
  const copy = staffCopy.ipd.tally;
  return e.kind === VISIT
    ? fill(e.quantity === 1 ? copy.visitOne : copy.visitMany, { n: String(e.quantity) })
    : `${e.itemName ?? ''}${e.quantity > 1 ? ` × ${e.quantity}` : ''}`;
}

/** The same with its amount, for who may see money. */
function textOf(e: TallyEntry): string {
  const amount = typeof e.amountPaise === 'number' ? formatPaise(e.amountPaise) : '';
  const what = nameOf(e);
  return amount ? fill(staffCopy.ipd.tally.priced, { name: what, price: amount }) : what;
}

/**
 * Take an entry back with a reason. Three windows that must not be mistaken for each other: remove an
 * unsigned entry, ask its doctor to take a signed one back, or (direct: the Admin) take it off the bill now.
 */
function ReverseEntryDialog({
  entry,
  direct,
  onClose,
  onDone,
}: {
  entry: TallyEntry;
  direct: boolean;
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
  const [title, line, action] = direct
    ? [copy.offBillTitle, copy.takeOffLine, copy.takeOff]
    : entry.signed
      ? [copy.askTitle, copy.askLine, copy.askBack]
      : [copy.removeTitle, copy.removeLine, copy.remove];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(
      !reason.trim() && ['reason', staffCopy.ipd.money.needReason, lines.reason],
    );
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    const route = direct ? 'take-back' : 'reverse';
    void change.send(`tally/${entry.id}/${route}`, { reason, idempotencyKey: key.current });
  }

  return (
    <Modal form title={title} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">
          {fill(line, { what: textOf(entry), date: dayMonth(entry.date) })}
        </p>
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
        <div className="settings-actions ipd-dialog-foot">
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
          <Button
            type="submit"
            // red only for the one that changes the bill at once
            variant={direct ? 'destructive' : undefined}
            disabled={change.saving}
            className="touch-target"
          >
            {change.saving ? staffCopy.ipd.admit.saving : action}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Another amount for one visit of a visiting doctor, with why. */
function VisitAmountDialog({
  entry,
  onClose,
  onDone,
}: {
  entry: TallyEntry;
  onClose: () => void;
  onDone: () => void;
}) {
  const copy = staffCopy.ipd.feeChange;
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const key = useRef(newIdempotencyKey());
  const lines = staffCopy.ipd.fieldErrors;
  const change = useBedChange(onDone, (refused) =>
    ipdFieldErrors(refused, {
      pricePaise: ['amount', lines.amount],
      reason: ['reason', lines.reason],
    }),
  );
  const close = () => change.close(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pricePaise = parseRupeesToPaise(amount);
    const refusal = refusalOf(
      !pricePaise && ['amount', copy.needAmount, lines.amount],
      !reason.trim() && ['reason', copy.needReason, lines.reason],
    );
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    void change.send(`tally/${entry.id}/fee`, {
      pricePaise,
      // the amount of one time as this window showed it (none yet: 0)
      previousPricePaise: (entry.amountPaise ?? 0) / entry.quantity,
      reason,
      idempotencyKey: key.current,
    });
  }

  return (
    <Modal form title={copy.title} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">
          {[textOf(entry), dayMonth(entry.date), entry.doctorName].join(' · ')}
        </p>
        <p className="type-small text-muted-foreground">
          {entry.signed ? copy.signedNote : copy.unsignedNote}
        </p>
        <InputField
          label={copy.amount}
          inputMode="decimal"
          value={amount}
          error={change.fields.errors.amount}
          onChange={(e) => {
            change.fields.clear('amount');
            setAmount(e.target.value);
          }}
        />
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
        <div className="settings-actions ipd-dialog-foot">
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving ? staffCopy.ipd.admit.saving : copy.action}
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

  const item = (p: Procedure, group: string): SearchOption => ({
    value: p.id,
    label:
      p.pricePaise === undefined
        ? p.name
        : fill(copy.priced, { name: p.name, price: formatPaise(p.pricePaise) }),
    search: p.name,
    group,
  });
  // a heading with nothing under it is never shown
  const whatOptions: SearchOption[] = [
    { value: VISIT, label: copy.visit, group: copy.groupVisits },
    ...ITEM_GROUPS.flatMap(([group, heading]) =>
      procedures.filter((p) => p.group === group).map((p) => item(p, copy[heading])),
    ),
  ];
  const doctorOptions: SearchOption[] = doctors.map((d) => ({ value: d.id, label: d.name }));
  // the consultant may not be among the doctors offered (or the list did not load): an empty box holds none
  const doneBy = doctors.some((d) => d.id === doctorId) ? doctorId : '';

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
      !what && ['what', copy.needWhat, lines.what],
      !doneBy && ['doctorId', copy.needDoctor, lines.doctor],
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
      doctorId: doneBy,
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
      <form
        ref={fields.box}
        className="section-stack ipd-tally-form"
        noValidate
        onSubmit={(e) => void submit(e)}
      >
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
          <SearchSelect
            label={copy.what}
            value={what}
            options={whatOptions}
            placeholder={copy.chooseWhat}
            disabled={saving}
            error={fields.errors.what}
            onChange={(value) => {
              fields.clear('what');
              setWhat(value);
            }}
          />
          <SearchSelect
            label={copy.doneBy}
            value={doctorId}
            options={doctorOptions}
            placeholder={copy.chooseDoctor}
            disabled={saving}
            error={fields.errors.doctorId}
            onChange={(value) => {
              fields.clear('doctorId');
              setDoctorId(value);
            }}
          />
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
        {what !== VISIT && what && date < view.today ? (
          // the list shows today's price; an earlier day is charged at its own
          <p className="type-small text-muted-foreground" role="status">
            {copy.priceOfDate}
          </p>
        ) : null}
        <div className="ipd-tally-foot">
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
  const [dialog, setDialog] = useState<{ entry: TallyEntry; direct: boolean } | null>(null);
  const busy = useRef(false);
  const [showGone, setShowGone] = useState(false);
  const [amountOf, setAmountOf] = useState<TallyEntry | null>(null);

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
    setAmountOf(null);
    await load();
    onChanged();
  }

  /** Opens the take back window and reads the tally again: the doctor may have signed meanwhile. */
  function ask(entry: TallyEntry) {
    // who may take it off the bill directly is offered only that
    setDialog({ entry, direct: Boolean(entry.canTakeBack) });
    void load();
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
  const money = view.entries.some((e) => e.amountPaise !== undefined);
  const originals = view.entries.filter((e) => !e.reversesId);
  const signedOf = (kind: string) =>
    originals.filter((e) => e.kind === kind && ['signed', 'takingBack'].includes(stateOf(e, byId)));
  const total = (list: TallyEntry[]) =>
    list.reduce((sum, e) => sum + (typeof e.amountPaise === 'number' ? e.amountPaise : 0), 0);
  // what goes beside the record: signing for the doctor, the sums for who sees money
  const side = canSign || money;
  // taking a charge off is signed on its own, never by a "sign all"
  const signable = view.entries.filter((e) => e.canSign && !e.reversesId);
  const takeBacks = view.entries.filter((e) => e.canSign && e.reversesId);
  const oldest = signable.map((e) => e.date).sort()[0];
  const goneCount = originals.filter((e) => stateOf(e, byId) === 'takenBack').length;
  const days = daysOf(view.entries, moves);
  const listed = (day: Day) =>
    day.entries.filter((e) => showGone || stateOf(e, byId) !== 'takenBack');
  const shownDays = days.filter((d) => d.moved || listed(d).length > 0);

  const row = (e: TallyEntry) => {
    const state = stateOf(e, byId);
    const reversal = e.reversedById ? byId.get(e.reversedById) : undefined;
    const gone = state === 'takenBack';
    return (
      <tr key={e.id} className={cn('tally-row', gone && 'text-muted-foreground')}>
        <td className="tally-what">
          {gone ? (
            <>
              <s>{nameOf(e)}</s>
              <span className="type-small">
                {reversal?.signed?.byAdmin
                  ? fill(copy.takenOff, {
                      name: reversal.signed.by,
                      reason: reversal.signed.reason ?? '',
                    })
                  : fill(copy.takenBack, { reason: reversal?.reason ?? '' })}
              </span>
            </>
          ) : (
            <span>{nameOf(e)}</span>
          )}
          {e.feeChange && !gone ? (
            <span className="type-small text-muted-foreground">
              {fill(staffCopy.ipd.feeChange.changed, {
                from: formatPaise(e.feeChange.fromPaise),
                name: e.feeChange.by,
                date: dayMonth(dayInZone(new Date(e.feeChange.at), hospitalTimeZone())),
                reason: e.feeChange.reason,
              })}
            </span>
          ) : null}
        </td>
        <td className="tally-doctor">{e.doctorName}</td>
        <td className="tally-status">
          {gone ? (
            <Badge variant="neutral">{copy.statusTakenBack}</Badge>
          ) : (
            <Badge variant={state === 'waiting' ? 'warning' : 'success'}>
              {state === 'waiting' ? copy.waiting : copy.signed}
            </Badge>
          )}
          {state === 'takingBack' ? (
            <span className="type-small text-muted-foreground">{copy.reversalWaiting}</span>
          ) : null}
          {state === 'waiting' && e.cannotSign ? (
            <span className="type-small text-muted-foreground">
              {staffCopy.ipd.visiting.cannotSign}
            </span>
          ) : null}
        </td>
        {money ? (
          <td className="tally-amount">
            {typeof e.amountPaise === 'number' ? (
              gone ? (
                <s>{formatPaise(e.amountPaise)}</s>
              ) : (
                formatPaise(e.amountPaise)
              )
            ) : null}
          </td>
        ) : null}
        <td className="tally-actions">
          {e.canChangeFee ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={fill(staffCopy.ipd.feeChange.actionTitle, { what: textOf(e) })}
              onClick={() => setAmountOf(e)}
            >
              {staffCopy.ipd.feeChange.action}
            </Button>
          ) : null}
          {e.canTakeBack ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={fill(copy.takeOffTitle, { what: textOf(e) })}
              onClick={() => ask(e)}
            >
              {copy.takeOff}
            </Button>
          ) : canWrite && view.open && !e.reversedById ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={fill(e.signed ? copy.askAria : copy.removeAria, { what: textOf(e) })}
              onClick={() => ask(e)}
            >
              {e.signed ? copy.askBack : copy.remove}
            </Button>
          ) : null}
        </td>
      </tr>
    );
  };
  const dayGroup = (day: Day) => {
    const live = day.entries.filter((e) => stateOf(e, byId) !== 'takenBack');
    return (
      <tbody key={day.date}>
        <tr className="tally-day">
          <th scope="rowgroup" colSpan={3} className="tally-day-name">
            <span>{dayMonth(day.date)}</span>
            {day.moved ? <span className="type-small">{day.moved}</span> : null}
          </th>
          {money ? (
            <td className="tally-day-total">
              {live.length > 0 ? (
                <>
                  <span className="type-small">{copy.dayTotal}</span>
                  <span>{formatPaise(total(live))}</span>
                </>
              ) : null}
            </td>
          ) : null}
          <td className="tally-day-end" />
        </tr>
        {listed(day).map(row)}
      </tbody>
    );
  };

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
            {shownDays.length === 0 ? (
              <p className="type-label">{copy.noEntries}</p>
            ) : (
              <div className="tally-record">
                <table className="ui-table tally-table" aria-label={copy.record}>
                  <thead>
                    <tr className="tally-head">
                      <th scope="col">{copy.colWhat}</th>
                      <th scope="col">{copy.doctor}</th>
                      <th scope="col">{copy.colStatus}</th>
                      {money ? (
                        <th scope="col" className="tally-amount">
                          {copy.colAmount}
                        </th>
                      ) : null}
                      <th scope="col">
                        <span className="sr-only">{copy.colActions}</span>
                      </th>
                    </tr>
                  </thead>
                  {shownDays.map(dayGroup)}
                </table>
              </div>
            )}
            {goneCount > 0 ? (
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-pressed={showGone}
                  onClick={() => setShowGone((s) => !s)}
                >
                  {showGone
                    ? copy.hideTakenBack
                    : fill(copy.showTakenBack, { n: String(goneCount) })}
                </Button>
              </div>
            ) : null}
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
      {amountOf ? (
        <VisitAmountDialog
          entry={amountOf}
          onClose={() => setAmountOf(null)}
          onDone={() => void changed()}
        />
      ) : null}
      {dialog ? (
        <ReverseEntryDialog
          entry={byId.get(dialog.entry.id) ?? dialog.entry}
          // signed while the window was open: whoever may take it off now is offered that
          direct={dialog.direct || Boolean(byId.get(dialog.entry.id)?.canTakeBack)}
          onClose={() => setDialog(null)}
          onDone={() => void changed()}
        />
      ) : null}
    </div>
  );
}
