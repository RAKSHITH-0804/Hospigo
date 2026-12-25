'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { HospitalDaysCard } from '@/components/ipd/hospital-days-card';
import { IpNumberCard } from '@/components/ipd/ip-number-card';
import { ProcedureItems } from '@/components/ipd/procedure-items';
import { RefundLimitCard } from '@/components/ipd/refund-limit-card';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { VisitingDoctorsCard } from '@/components/ipd/visiting-doctors';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { DataTable } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import {
  type FieldErrors,
  oneMessage,
  refusalOf,
  useFieldErrors,
  type Failed,
  type Refusal,
} from '@/components/ui/field-errors';
import { Modal } from '@/components/ui/modal';
import { paiseToRupeesText, parseRupeesToPaise, formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { bedName } from '@/lib/ipd/beds';
import { ipdSend, loadSetup } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors, type ConflictMap, type FieldMap } from '@/lib/ipd/errors';
import type {
  IpdSetup,
  ProcedureList,
  RoomCategory,
  SetupBed,
  SetupWard,
  VisitFee,
  WardGender,
} from '@/lib/ipd/types';
import type { SeriesRow } from '@/lib/masters/types';
import { errorMessageFor, type PatientsApiError } from '@/lib/patients/client';
import { formatDateOnly } from '@/lib/patients/format';
import { fill } from '@/lib/opd/clinical-format';

const GENDERS: readonly WardGender[] = ['ANYONE', 'MALE_ONLY', 'FEMALE_ONLY'];

const AMOUNT_FIELDS = [
  ['nursingChargePaise', 'nursing'],
  ['dutyDoctorChargePaise', 'dutyDoctor'],
  ['depositIpdPaise', 'depositIpd'],
  ['depositSurgeryPaise', 'depositSurgery'],
  ['billAlertPaise', 'billAlert'],
] as const;

/** The amounts form: its boxes sit in two cards. */
const AMOUNTS_FORM = 'ipd-amounts';

const EMPTY_BULK: Record<string, string> = { prefix: '', from: '', to: '', beds: '1' };

type Dialog =
  | { kind: 'category'; category: RoomCategory | null }
  | { kind: 'rate'; category: RoomCategory }
  | { kind: 'ward'; ward: SetupWard | null }
  | { kind: 'beds'; ward: SetupWard }
  | { kind: 'bed'; ward: SetupWard; bed: SetupBed }
  | { kind: 'removeWard'; ward: SetupWard }
  | { kind: 'removeCategory'; category: RoomCategory }
  | { kind: 'visitFee'; doctor: VisitFee }
  | null;

type Form = Record<string, string>;

/** One change sent to the API: the method, the path under /ipd and the body. */
type Call = { method: 'POST' | 'PUT'; path: string; body?: object };

/** IPD setup of the active branch: room categories and rates, wards or rooms, and the amounts. */
export function IpdSetupScreen({
  initial,
  initialErrorCode,
  numberSeriesHref,
  ipSeries = null,
  procedures,
}: {
  /** The procedure items read on the server (null: read them here; left out: no procedures block). */
  procedures?: ProcedureList | null;
  /** The IP number series, for a person who may open the number series. */
  ipSeries?: SeriesRow | null;
  initial: IpdSetup | null;
  initialErrorCode: string | null;
  /** The number series screen, for a person who may open it. */
  numberSeriesHref: string | null;
}) {
  const copy = staffCopy.ipd.setup;
  const cat = copy.categories;
  const wardCopy = copy.wards;
  const amountCopy = copy.amounts;
  const lines = staffCopy.ipd.fieldErrors;
  const required = staffCopy.ipd.errors.reasons.REQUIRED!;
  const [setup, setSetup] = useState(initial);
  const [loadError, setLoadError] = useState(
    initialErrorCode ? errorMessageFor(initialErrorCode) : null,
  );
  const [dialog, setDialog] = useState<Dialog>(null);
  const [form, setForm] = useState<Form>({});
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Form>(() => amountForm(initial));
  const [amountError, setAmountError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [bulk, setBulk] = useState<Form>(EMPTY_BULK);
  const [bulkError, setBulkError] = useState<string | null>(null);
  /** Which of the two cards' Save buttons was pressed: its errors show there. */
  const [savedFrom, setSavedFrom] = useState<'fees' | 'deposits'>('deposits');
  const messages = useRef<HTMLDivElement>(null);
  const windowFields = useFieldErrors();
  const bulkFields = useFieldErrors();
  // the amount boxes sit in two cards and belong to one form
  const amountFields = useFieldErrors<HTMLDivElement>(
    `[form="${AMOUNTS_FORM}"][aria-invalid="true"]`,
  );

  // the answer of a button far down the page is brought into view
  useEffect(() => {
    if (flash || (error && !dialog)) messages.current?.scrollIntoView?.({ block: 'nearest' });
  }, [flash, error, dialog]);

  function amountForm(data: IpdSetup | null): Form {
    return Object.fromEntries(
      AMOUNT_FIELDS.map(([key]) => [key, paiseToRupeesText(data?.settings[key] ?? 0)]),
    );
  }

  async function reload() {
    const result = await loadSetup();
    if (result.ok) {
      // the amount boxes were never filled when the first load failed
      if (!setup) setAmounts(amountForm(result.data));
      setSetup(result.data);
      setLoadError(null);
      return result.data;
    }
    setLoadError(ipdErrorMessage(result));
    return null;
  }

  function open(next: NonNullable<Dialog>, values: Form = {}) {
    setDialog(next);
    setForm(values);
    setError(null);
    setFlash(null);
    windowFields.show({});
  }

  /** A window stays while its change is being saved, so a late answer cannot close another one. */
  const close = () => {
    if (!busy.current) setDialog(null);
  };
  const set = (key: string) => (event: { target: { value: string } }) => {
    windowFields.clear(key);
    setForm((f) => ({ ...f, [key]: event.target.value }));
  };

  /** A box that must not be empty. */
  const empty = (value: string | undefined, field: string, line: string) =>
    !(value ?? '').trim() && ([field, required, line] as const);
  /** A box that must hold a whole number: text would travel as nothing and be called missing. */
  const notWhole = (value: string | undefined, field: string, line: string) => {
    const typed = (value ?? '').trim();
    if (!typed) return [field, required, line] as const;
    return (
      !/^\d+$/.test(typed) &&
      ([field, staffCopy.ipd.errors.reasons.NOT_A_WHOLE_NUMBER!, lines.wholeNumber] as const)
    );
  };
  /** A box that must hold an amount in rupees. */
  const notAmount = (value: string | undefined, field: string, line: string) =>
    parseRupeesToPaise(value ?? '') === null &&
    // a wrong amount says how to type it, on the box
    ([field, amountCopy.invalid, (value ?? '').trim() ? amountCopy.invalid : line] as const);

  // which box a refusal of the API is about
  const windowMap: FieldMap = {
    name: ['name', lines.name],
    ratePaise: ['rate', lines.rate],
    effectiveFrom: ['effectiveFrom', lines.date],
    categoryId: ['categoryId', lines.category],
    gender: ['gender', staffCopy.ipd.errors.reasons.CHOICE_INVALID!],
    beds: ['beds', lines.beds],
    count: ['count', lines.beds],
    feePaise: ['fee', lines.fee],
  };
  const windowConflicts: ConflictMap = {
    NAME_USED: ['name', lines.nameUsed],
    CATEGORY_INACTIVE: ['categoryId', staffCopy.ipd.errors.conflicts.CATEGORY_INACTIVE!],
    GENDER_IN_USE: ['gender', staffCopy.ipd.errors.conflicts.GENDER_IN_USE!],
  };
  const bulkMap: FieldMap = {
    prefix: ['prefix', lines.prefix],
    from: ['from', lines.firstNumber],
    to: ['to', lines.lastNumber],
    categoryId: ['categoryId', lines.category],
    beds: ['beds', lines.beds],
  };
  const amountMap: FieldMap = Object.fromEntries(
    AMOUNT_FIELDS.map(([key]) => [key, [key, lines.amount] as const]),
  );

  /** Send one change, once; reload what is shown when it is accepted. */
  async function send(
    call: Call,
    onError: (text: string, refused: PatientsApiError) => void,
    done: string = copy.saved,
  ) {
    if (busy.current) return false;
    busy.current = true;
    setSaving(true);
    const result = await ipdSend(call.method, call.path, call.body);
    if (result.ok) {
      await reload();
      setFlash(done);
    } else {
      onError(ipdErrorMessage(result), result);
    }
    busy.current = false;
    setSaving(false);
    return result.ok;
  }

  async function submit(event: FormEvent<HTMLFormElement>, call: Call | Refusal, done?: string) {
    event.preventDefault();
    /** A window says a refusal once: on its box, or at the top when it is about no box. */
    const say = (marked: FieldErrors, message: string, whole = false) => {
      const once = oneMessage(marked, message, whole);
      setError(once.banner);
      windowFields.show(once.fields);
    };
    if ('message' in call) {
      say(call.fields, call.message);
      return;
    }
    setError(null);
    windowFields.show({});
    const refused = (text: string, result: PatientsApiError) =>
      say(ipdFieldErrors(result, windowMap, windowConflicts), text, result.code === 'IPD_CONFLICT');
    if (await send(call, refused, done)) setDialog(null);
  }

  /** A switch or a remove on a card: the answer is shown at the top. */
  async function act(call: Call) {
    setFlash(null);
    setError(null);
    if (await send(call, setError)) setDialog(null);
  }

  if (!setup) {
    return (
      <div className="section-stack">
        <p className="type-label text-muted-foreground">{copy.description}</p>
        <Alert tone="danger">{loadError ?? copy.loadError}</Alert>
        <div>
          <Button type="button" onClick={() => void reload()}>
            {copy.retry}
          </Button>
        </div>
      </div>
    );
  }

  const activeCategories = setup.categories.filter((c) => c.active);
  const categoryName = (id: string) => setup.categories.find((c) => c.id === id)?.name ?? '';
  const money = (field: string) => parseRupeesToPaise(form[field] ?? '');
  const count = (field: string) => Number(form[field]);

  const footer = (label: string = copy.save) => (
    <div className="settings-actions">
      <Button type="submit" disabled={saving} className="touch-target">
        {saving ? copy.saving : label}
      </Button>
      <Button type="button" variant="outline" disabled={saving} onClick={close}>
        {copy.cancel}
      </Button>
    </div>
  );

  const modal = (
    title: string,
    call: () => Call | Refusal,
    fields: ReactNode,
    label?: string,
    done?: () => string,
  ) => (
    <Modal narrow form title={title} onClose={close}>
      <form
        ref={windowFields.box}
        className="section-stack"
        noValidate
        onSubmit={(event) => void submit(event, call(), done?.())}
      >
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <fieldset disabled={saving} className="section-stack">
          {fields}
        </fieldset>
        {footer(label)}
      </form>
    </Modal>
  );

  const categorySelect = (
    <SelectField
      label={wardCopy.category}
      value={form.categoryId ?? ''}
      error={windowFields.errors.categoryId}
      onChange={set('categoryId')}
    >
      {setup.categories
        .filter((c) => c.active || c.id === form.categoryId)
        .map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
    </SelectField>
  );

  const genderSelect = (
    <SelectField
      label={wardCopy.gender}
      value={form.gender ?? 'ANYONE'}
      error={windowFields.errors.gender}
      onChange={set('gender')}
    >
      {GENDERS.map((g) => (
        <option key={g} value={g}>
          {staffCopy.ipd.genders[g]}
        </option>
      ))}
    </SelectField>
  );

  const newWard = () => ({ categoryId: activeCategories[0]?.id ?? '', gender: 'ANYONE' });

  const bulkFrom = Number(bulk.from);
  const bulkTo = Number(bulk.to);
  const bulkRange = bulk.prefix && bulkFrom >= 1 && bulkTo >= bulkFrom;
  // a category switched off meanwhile is no longer the chosen one
  const bulkCategory = activeCategories.some((c) => c.id === bulk.categoryId)
    ? bulk.categoryId!
    : (activeCategories[0]?.id ?? '');
  const setBulkField = (key: string) => (event: { target: { value: string } }) => {
    bulkFields.clear(key);
    setBulk((f) => ({ ...f, [key]: event.target.value }));
  };

  async function createMany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBulkError(null);
    setFlash(null);
    const refusal = refusalOf(
      empty(bulk.prefix, 'prefix', lines.prefix),
      notWhole(bulk.from, 'from', lines.firstNumber),
      notWhole(bulk.to, 'to', lines.lastNumber),
      notWhole(bulk.beds, 'beds', lines.beds),
    );
    if (refusal) {
      setBulkError(refusal.message);
      bulkFields.show(refusal.fields);
      return;
    }
    bulkFields.show({});
    const ok = await send(
      {
        method: 'POST',
        path: 'wards/bulk',
        body: {
          prefix: bulk.prefix ?? '',
          from: bulkFrom,
          to: bulkTo,
          categoryId: bulkCategory,
          gender: bulk.gender || 'ANYONE',
          beds: Number(bulk.beds),
        },
      },
      (text, result) => {
        setBulkError(text);
        bulkFields.show(
          ipdFieldErrors(result, bulkMap, {
            CATEGORY_INACTIVE: windowConflicts.CATEGORY_INACTIVE!,
          }),
        );
      },
      fill(wardCopy.created, { n: String(bulkTo - bulkFrom + 1) }),
    );
    if (ok) setBulk(EMPTY_BULK);
  }

  function saveAmounts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: Record<string, number> = {};
    const bad: Failed[] = [];
    for (const [key] of AMOUNT_FIELDS) {
      const typed = amounts[key] ?? '';
      const paise = parseRupeesToPaise(typed);
      if (paise === null) {
        bad.push([key, amountCopy.invalid, typed.trim() ? lines.amountInvalid : lines.amount]);
      } else {
        body[key] = paise;
      }
    }
    const refusal = refusalOf(...bad);
    if (refusal) {
      setAmountError(refusal.message);
      amountFields.show(refusal.fields);
      return;
    }
    setAmountError(null);
    amountFields.show({});
    setFlash(null);
    void send({ method: 'PUT', path: 'settings', body }, (text, result) => {
      setAmountError(text);
      amountFields.show(ipdFieldErrors(result, amountMap));
    });
  }

  const amountField = ([key, label]: (typeof AMOUNT_FIELDS)[number]) => (
    <InputField
      key={key}
      label={amountCopy[label]}
      form={AMOUNTS_FORM}
      inputMode="decimal"
      disabled={saving}
      value={amounts[key] ?? ''}
      error={amountFields.errors[key]}
      onChange={(e) => {
        amountFields.clear(key);
        setAmounts((a) => ({ ...a, [key]: e.target.value }));
      }}
    />
  );

  const bedsOf = (categoryId: string) =>
    setup.wards.filter((w) => w.categoryId === categoryId).reduce((n, w) => n + w.beds.length, 0);

  return (
    <div className="section-stack">
      <p className="type-label text-muted-foreground">{copy.description}</p>
      <div ref={messages} className="section-stack">
        {loadError ? <Alert tone="danger">{loadError}</Alert> : null}
        {dialog === null && flash ? <Alert tone="success">{flash}</Alert> : null}
        {dialog === null && error ? <Alert tone="danger">{error}</Alert> : null}
      </div>

      <div ref={amountFields.box} className="ipd-with-column">
        <div className="ipd-side">
          <IpdCard
            title={cat.title}
            hint={cat.hint}
            actions={
              <Button
                type="button"
                variant="outline"
                onClick={() => open({ kind: 'category', category: null })}
              >
                {cat.add}
              </Button>
            }
          >
            {setup.categories.length === 0 ? (
              <p className="type-label">{cat.empty}</p>
            ) : (
              <DataTable
                ariaLabel={cat.title}
                stackOnPhone
                stacksBelow="tight"
                rows={setup.categories}
                columns={[
                  {
                    id: 'name',
                    header: cat.colName,
                    cell: (c) => (
                      <>
                        <strong className="type-label-strong">{c.name}</strong>{' '}
                        {c.active ? null : <Badge variant="neutral">{copy.inactive}</Badge>}
                      </>
                    ),
                  },
                  {
                    id: 'rate',
                    header: cat.colRate,
                    cell: (c) => (
                      <>
                        <span>
                          {c.ratePaise === null
                            ? cat.noRate
                            : fill(cat.perDay, { rate: formatPaise(c.ratePaise) })}
                        </span>
                        {c.next ? (
                          <span className="type-small text-muted-foreground">
                            {' '}
                            {fill(cat.next, {
                              rate: formatPaise(c.next.ratePaise),
                              date: formatDateOnly(c.next.effectiveFrom),
                            })}
                          </span>
                        ) : null}
                      </>
                    ),
                  },
                  {
                    id: 'use',
                    header: cat.colUse,
                    cell: (c) =>
                      fill(cat.inUse, { wards: String(c.wardCount), beds: String(bedsOf(c.id)) }),
                  },
                  {
                    id: 'actions',
                    header: cat.actions,
                    cell: (c) => (
                      <div
                        className={`row-actions ${c.wardCount === 0 ? 'row-actions-four' : 'row-actions-three'}`}
                      >
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`${c.name}: ${cat.changeRate}`}
                          onClick={() =>
                            open(
                              { kind: 'rate', category: c },
                              { rate: '', effectiveFrom: setup.today },
                            )
                          }
                        >
                          {cat.changeRate}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`${c.name}: ${copy.edit}`}
                          onClick={() => open({ kind: 'category', category: c }, { name: c.name })}
                        >
                          {copy.edit}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={saving}
                          aria-label={`${c.name}: ${c.active ? copy.off : copy.on}`}
                          onClick={() =>
                            void act({
                              method: 'PUT',
                              path: `categories/${c.id}`,
                              body: { active: !c.active },
                            })
                          }
                        >
                          {c.active ? copy.off : copy.on}
                        </Button>
                        {c.wardCount === 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            disabled={saving}
                            aria-label={`${c.name}: ${copy.remove}`}
                            onClick={() => open({ kind: 'removeCategory', category: c })}
                          >
                            {copy.remove}
                          </Button>
                        ) : null}
                      </div>
                    ),
                  },
                ]}
              />
            )}
            <p className="type-small text-muted-foreground">{cat.foot}</p>
          </IpdCard>

          <IpdCard
            title={wardCopy.title}
            hint={wardCopy.hint}
            actions={
              <Button
                type="button"
                variant="outline"
                disabled={activeCategories.length === 0}
                onClick={() => open({ kind: 'ward', ward: null }, { ...newWard(), beds: '1' })}
              >
                {wardCopy.add}
              </Button>
            }
          >
            {activeCategories.length === 0 ? (
              <p className="type-label">{wardCopy.noCategory}</p>
            ) : setup.wards.length === 0 ? (
              <p className="type-label">{wardCopy.empty}</p>
            ) : null}
            {setup.wards.length > 0 ? (
              <DataTable
                ariaLabel={wardCopy.title}
                stackOnPhone
                stacksBelow="tight"
                rows={setup.wards}
                columns={[
                  {
                    id: 'name',
                    header: wardCopy.colName,
                    cell: (w) => (
                      <>
                        <strong className="type-label-strong">{w.name}</strong>{' '}
                        {w.active ? null : <Badge variant="warning">{copy.inactive}</Badge>}
                      </>
                    ),
                  },
                  {
                    id: 'category',
                    header: wardCopy.category,
                    cell: (w) => categoryName(w.categoryId),
                  },
                  {
                    id: 'beds',
                    header: wardCopy.colBeds,
                    cell: (w) => (
                      <div className="bed-chips">
                        {w.beds.map((b) => {
                          const name = `${bedName(w.name, b.bedNo, w.beds.length)}${b.active ? '' : ` · ${copy.inactive}`}`;
                          return (
                            <Button
                              key={b.id}
                              type="button"
                              size="sm"
                              variant="outline"
                              className="bed-chip"
                              data-off={b.active ? undefined : true}
                              aria-label={name}
                              title={b.active ? undefined : name}
                              onClick={() => open({ kind: 'bed', ward: w, bed: b })}
                            >
                              {b.bedNo}
                            </Button>
                          );
                        })}
                      </div>
                    ),
                  },
                  {
                    id: 'gender',
                    labelOnPhone: true,
                    header: wardCopy.gender,
                    cell: (w) => staffCopy.ipd.genders[w.gender],
                  },
                  {
                    id: 'actions',
                    header: wardCopy.actions,
                    cell: (w) => (
                      <div className="row-actions row-actions-four">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`${w.name}: ${wardCopy.addBeds}`}
                          onClick={() => open({ kind: 'beds', ward: w }, { count: '1' })}
                        >
                          {wardCopy.addBeds}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`${w.name}: ${copy.edit}`}
                          onClick={() =>
                            open(
                              { kind: 'ward', ward: w },
                              { name: w.name, categoryId: w.categoryId, gender: w.gender },
                            )
                          }
                        >
                          {copy.edit}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={saving}
                          aria-label={`${w.name}: ${w.active ? copy.off : copy.on}`}
                          onClick={() =>
                            void act({
                              method: 'PUT',
                              path: `wards/${w.id}`,
                              body: { active: !w.active },
                            })
                          }
                        >
                          {w.active ? copy.off : copy.on}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          aria-label={`${w.name}: ${copy.remove}`}
                          onClick={() => open({ kind: 'removeWard', ward: w })}
                        >
                          {copy.remove}
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            ) : null}
            <p className="type-small text-muted-foreground">{wardCopy.foot}</p>
          </IpdCard>

          {activeCategories.length > 0 ? (
            <IpdCard title={wardCopy.addMany} hint={wardCopy.manyHint}>
              <form
                ref={bulkFields.box}
                className="section-stack"
                noValidate
                onSubmit={(e) => void createMany(e)}
              >
                {bulkError ? <Alert tone="danger">{bulkError}</Alert> : null}
                <fieldset disabled={saving} className="form-grid">
                  <InputField
                    label={wardCopy.prefix}
                    value={bulk.prefix ?? ''}
                    error={bulkFields.errors.prefix}
                    onChange={setBulkField('prefix')}
                  />
                  <InputField
                    label={wardCopy.from}
                    inputMode="numeric"
                    value={bulk.from ?? ''}
                    error={bulkFields.errors.from}
                    onChange={setBulkField('from')}
                  />
                  <InputField
                    label={wardCopy.to}
                    inputMode="numeric"
                    value={bulk.to ?? ''}
                    error={bulkFields.errors.to}
                    onChange={setBulkField('to')}
                  />
                  <SelectField
                    label={wardCopy.category}
                    value={bulkCategory}
                    error={bulkFields.errors.categoryId}
                    onChange={setBulkField('categoryId')}
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </SelectField>
                  <SelectField
                    label={wardCopy.gender}
                    value={bulk.gender || 'ANYONE'}
                    onChange={setBulkField('gender')}
                  >
                    {GENDERS.map((g) => (
                      <option key={g} value={g}>
                        {staffCopy.ipd.genders[g]}
                      </option>
                    ))}
                  </SelectField>
                  <InputField
                    label={wardCopy.bedsEach}
                    inputMode="numeric"
                    value={bulk.beds ?? ''}
                    error={bulkFields.errors.beds}
                    onChange={setBulkField('beds')}
                  />
                </fieldset>
                {bulkRange ? (
                  <p className="type-label" role="status">
                    {fill(wardCopy.preview, {
                      first: `${bulk.prefix}${bulkFrom}`,
                      last: `${bulk.prefix}${bulkTo}`,
                    })}
                  </p>
                ) : null}
                <div>
                  <Button type="submit" disabled={saving} className="touch-target">
                    {bulkRange
                      ? fill(wardCopy.createMany, { n: String(bulkTo - bulkFrom + 1) })
                      : wardCopy.create}
                  </Button>
                </div>
              </form>
            </IpdCard>
          ) : null}

          <IpdCard title={copy.daily.title} hint={copy.daily.hint}>
            {amountError && savedFrom === 'fees' ? (
              <Alert tone="danger">{amountError}</Alert>
            ) : null}
            <div className="form-grid">{AMOUNT_FIELDS.slice(0, 2).map(amountField)}</div>
            <div>
              <Button
                type="submit"
                form={AMOUNTS_FORM}
                disabled={saving}
                className="touch-target"
                onClick={() => setSavedFrom('fees')}
              >
                {saving ? copy.saving : copy.daily.save}
              </Button>
            </div>
          </IpdCard>

          <IpdCard title={copy.visitFees.title} hint={copy.visitFees.hint}>
            {(setup.visitFees ?? []).length === 0 ? (
              <p className="type-label">{copy.visitFees.noDoctors}</p>
            ) : (
              <DataTable
                ariaLabel={copy.visitFees.title}
                stackOnPhone
                rows={(setup.visitFees ?? []).map((v) => ({ ...v, id: v.doctorId }))}
                columns={[
                  {
                    id: 'doctor',
                    header: copy.visitFees.doctor,
                    cell: (v) => (
                      <>
                        {v.name}
                        {v.cannotSign ? (
                          <span className="type-small text-muted-foreground">
                            {' '}
                            {staffCopy.ipd.visiting.cannotSign}
                          </span>
                        ) : null}
                      </>
                    ),
                  },
                  {
                    id: 'department',
                    header: copy.visitFees.department,
                    cell: (v) => v.department ?? '',
                  },
                  {
                    id: 'fee',
                    labelOnPhone: true,
                    header: copy.visitFees.fee,
                    align: 'end',
                    cell: (v) => (
                      <>
                        {v.feePaise === null ? copy.visitFees.notSet : formatPaise(v.feePaise)}
                        {v.next ? (
                          <span className="type-small text-muted-foreground">
                            {' '}
                            {fill(copy.visitFees.next, {
                              fee: formatPaise(v.next.feePaise),
                              date: formatDateOnly(v.next.effectiveFrom),
                            })}
                          </span>
                        ) : null}
                      </>
                    ),
                  },
                  {
                    id: 'change',
                    header: copy.visitFees.changeColumn,
                    align: 'end',
                    cell: (v) => (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={fill(copy.visitFees.changeTitle, { name: v.name })}
                        onClick={() =>
                          open(
                            { kind: 'visitFee', doctor: v },
                            {
                              fee: v.feePaise === null ? '' : paiseToRupeesText(v.feePaise),
                              effectiveFrom: setup.today,
                            },
                          )
                        }
                      >
                        {copy.visitFees.change}
                      </Button>
                    ),
                  },
                ]}
              />
            )}
          </IpdCard>

          {procedures === undefined ? null : <ProcedureItems initial={procedures} />}

          {setup.hasVisitingDoctors ? (
            <VisitingDoctorsCard onChanged={() => void reload()} />
          ) : null}

          <IpdCard title={copy.counting.title}>
            <div className="form-grid">
              <div className="ipd-bed">
                <strong className="type-label-strong">{copy.counting.insurance}</strong>
                <span className="type-small">{copy.counting.insuranceText}</span>
              </div>
              <div className="ipd-bed">
                <strong className="type-label-strong">{copy.counting.selfPay}</strong>
                <span className="type-small">{copy.counting.selfPayText}</span>
              </div>
            </div>
          </IpdCard>
        </div>

        <div className="ipd-side">
          {numberSeriesHref ? <IpNumberCard initial={ipSeries} href={numberSeriesHref} /> : null}
          {setup.refundAloneLimit ? (
            <RefundLimitCard limit={setup.refundAloneLimit} onSaved={() => void reload()} />
          ) : null}
          {setup.backDates ? (
            <HospitalDaysCard
              kind="backDates"
              setting={setup.backDates}
              onSaved={() => void reload()}
            />
          ) : null}
          {setup.earlierResults ? (
            <HospitalDaysCard
              kind="earlier"
              setting={setup.earlierResults}
              onSaved={() => void reload()}
            />
          ) : null}
          <IpdCard title={amountCopy.title} hint={amountCopy.hint}>
            <form id={AMOUNTS_FORM} className="section-stack" noValidate onSubmit={saveAmounts}>
              {amountError && savedFrom === 'deposits' ? (
                <Alert tone="danger">{amountError}</Alert>
              ) : null}
              {AMOUNT_FIELDS.slice(2).map(amountField)}
              <div>
                <Button
                  type="submit"
                  disabled={saving}
                  className="touch-target"
                  onClick={() => setSavedFrom('deposits')}
                >
                  {saving ? copy.saving : copy.save}
                </Button>
              </div>
            </form>
          </IpdCard>
        </div>
      </div>

      {dialog?.kind === 'category'
        ? modal(
            dialog.category ? cat.editTitle : cat.add,
            () => {
              const noName = empty(form.name, 'name', lines.name);
              if (dialog.category) {
                return (
                  refusalOf(noName) ?? {
                    method: 'PUT',
                    path: `categories/${dialog.category.id}`,
                    body: { name: form.name ?? '' },
                  }
                );
              }
              return (
                refusalOf(noName, notAmount(form.rate, 'rate', lines.rate)) ?? {
                  method: 'POST',
                  path: 'categories',
                  body: { name: form.name ?? '', ratePaise: money('rate') },
                }
              );
            },
            <>
              <InputField
                label={cat.name}
                value={form.name ?? ''}
                error={windowFields.errors.name}
                onChange={set('name')}
              />
              {dialog.category ? null : (
                <InputField
                  label={cat.rate}
                  inputMode="decimal"
                  value={form.rate ?? ''}
                  error={windowFields.errors.rate}
                  onChange={set('rate')}
                />
              )}
            </>,
          )
        : null}

      {dialog?.kind === 'rate'
        ? modal(
            fill(cat.rateTitle, { name: dialog.category.name }),
            () =>
              refusalOf(
                notAmount(form.rate, 'rate', lines.rate),
                empty(form.effectiveFrom, 'effectiveFrom', lines.date),
              ) ?? {
                method: 'POST',
                path: `categories/${dialog.category.id}/rates`,
                body: { ratePaise: money('rate'), effectiveFrom: form.effectiveFrom ?? '' },
              },
            <>
              <InputField
                label={cat.rate}
                inputMode="decimal"
                value={form.rate ?? ''}
                error={windowFields.errors.rate}
                onChange={set('rate')}
              />
              <DateTimePicker
                label={cat.from}
                min={setup.today}
                value={form.effectiveFrom ?? ''}
                error={windowFields.errors.effectiveFrom}
                onChange={(value) => set('effectiveFrom')({ target: { value } })}
              />
              <p className="type-label-strong">{cat.history}</p>
              <ul className="row-list">
                {dialog.category.rates.map((r, i) => (
                  <li key={`${r.effectiveFrom}-${i}`} className="type-small">
                    {fill(cat.next, {
                      rate: formatPaise(r.ratePaise),
                      date: formatDateOnly(r.effectiveFrom),
                    })}
                  </li>
                ))}
              </ul>
            </>,
          )
        : null}

      {dialog?.kind === 'ward'
        ? modal(
            dialog.ward ? wardCopy.editTitle : wardCopy.add,
            () => {
              const body = {
                name: form.name ?? '',
                categoryId: form.categoryId ?? '',
                gender: form.gender ?? 'ANYONE',
              };
              const refusal = refusalOf(
                empty(form.name, 'name', lines.name),
                !dialog.ward && notWhole(form.beds, 'beds', lines.beds),
              );
              if (refusal) return refusal;
              return dialog.ward
                ? { method: 'PUT', path: `wards/${dialog.ward.id}`, body }
                : { method: 'POST', path: 'wards', body: { ...body, beds: count('beds') } };
            },
            <>
              <InputField
                label={wardCopy.name}
                value={form.name ?? ''}
                error={windowFields.errors.name}
                onChange={set('name')}
              />
              {categorySelect}
              {genderSelect}
              {dialog.ward ? null : (
                <InputField
                  label={wardCopy.beds}
                  inputMode="numeric"
                  value={form.beds ?? ''}
                  error={windowFields.errors.beds}
                  onChange={set('beds')}
                />
              )}
            </>,
          )
        : null}

      {dialog?.kind === 'visitFee'
        ? modal(
            fill(copy.visitFees.changeTitle, { name: dialog.doctor.name }),
            () =>
              refusalOf(
                notAmount(form.fee, 'fee', lines.fee),
                empty(form.effectiveFrom, 'effectiveFrom', lines.date),
              ) ?? {
                method: 'PUT',
                path: `visit-fees/${dialog.doctor.doctorId}`,
                body: { feePaise: money('fee'), effectiveFrom: form.effectiveFrom ?? '' },
              },
            <>
              <InputField
                label={copy.visitFees.amount}
                inputMode="decimal"
                value={form.fee ?? ''}
                error={windowFields.errors.fee}
                onChange={set('fee')}
              />
              <DateTimePicker
                label={copy.visitFees.from}
                min={setup.today}
                value={form.effectiveFrom ?? ''}
                error={windowFields.errors.effectiveFrom}
                onChange={(value) => set('effectiveFrom')({ target: { value } })}
              />
            </>,
          )
        : null}

      {dialog?.kind === 'beds'
        ? modal(
            fill(wardCopy.addBedsTitle, { name: dialog.ward.name }),
            () =>
              refusalOf(notWhole(form.count, 'count', lines.beds)) ?? {
                method: 'POST',
                path: `wards/${dialog.ward.id}/beds`,
                body: { count: count('count') },
              },
            <InputField
              label={wardCopy.count}
              inputMode="numeric"
              value={form.count ?? ''}
              error={windowFields.errors.count}
              onChange={set('count')}
            />,
          )
        : null}

      {dialog?.kind === 'bed' ? (
        <Modal
          narrow
          title={bedName(dialog.ward.name, dialog.bed.bedNo, dialog.ward.beds.length)}
          onClose={close}
        >
          <div className="section-stack">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <p className="type-small text-muted-foreground">{wardCopy.bedHint}</p>
            <div className="settings-actions">
              <Button
                type="button"
                disabled={saving}
                onClick={() =>
                  void act({
                    method: 'PUT',
                    path: `beds/${dialog.bed.id}`,
                    body: { active: !dialog.bed.active },
                  })
                }
              >
                {dialog.bed.active ? copy.off : copy.on}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => void act({ method: 'POST', path: `beds/${dialog.bed.id}/remove` })}
              >
                {copy.remove}
              </Button>
              <Button type="button" variant="outline" disabled={saving} onClick={close}>
                {copy.cancel}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {dialog?.kind === 'removeCategory' ? (
        <Modal
          narrow
          title={fill(wardCopy.removeTitle, { name: dialog.category.name })}
          onClose={close}
        >
          <div className="section-stack">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <p className="type-label">{wardCopy.removeText}</p>
            <div className="settings-actions">
              <Button
                type="button"
                variant="destructive"
                disabled={saving}
                onClick={() =>
                  void act({ method: 'POST', path: `categories/${dialog.category.id}/remove` })
                }
              >
                {copy.remove}
              </Button>
              <Button type="button" variant="outline" disabled={saving} onClick={close}>
                {copy.cancel}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {dialog?.kind === 'removeWard' ? (
        <Modal
          narrow
          title={fill(wardCopy.removeTitle, { name: dialog.ward.name })}
          onClose={close}
        >
          <div className="section-stack">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <p className="type-label">{wardCopy.removeText}</p>
            <div className="settings-actions">
              <Button
                type="button"
                variant="destructive"
                disabled={saving}
                onClick={() => void act({ method: 'POST', path: `wards/${dialog.ward.id}/remove` })}
              >
                {copy.remove}
              </Button>
              <Button type="button" variant="outline" disabled={saving} onClick={close}>
                {copy.cancel}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
