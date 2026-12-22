'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField, SelectField } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { paiseToRupeesText, parseRupeesToPaise, formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { bedName } from '@/lib/ipd/beds';
import { ipdSend, loadSetup } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { IpdSetup, RoomCategory, SetupBed, SetupWard, WardGender } from '@/lib/ipd/types';
import { errorMessageFor } from '@/lib/patients/client';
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

type Dialog =
  | { kind: 'category'; category: RoomCategory | null }
  | { kind: 'rate'; category: RoomCategory }
  | { kind: 'ward'; ward: SetupWard | null }
  | { kind: 'bulk' }
  | { kind: 'beds'; ward: SetupWard }
  | { kind: 'bed'; ward: SetupWard; bed: SetupBed }
  | { kind: 'removeWard'; ward: SetupWard }
  | { kind: 'removeCategory'; category: RoomCategory }
  | null;

type Form = Record<string, string>;

/** One change sent to the API: the method, the path under /ipd and the body. */
type Call = { method: 'POST' | 'PUT'; path: string; body?: object };

/** IPD setup of the active branch: room categories and rates, wards or rooms, and the amounts. */
export function IpdSetupScreen({
  initial,
  initialErrorCode,
  numberSeriesHref,
}: {
  initial: IpdSetup | null;
  initialErrorCode: string | null;
  /** The number series screen, for a person who may open it. */
  numberSeriesHref: string | null;
}) {
  const copy = staffCopy.ipd.setup;
  const cat = copy.categories;
  const wardCopy = copy.wards;
  const amountCopy = copy.amounts;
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
  const messages = useRef<HTMLDivElement>(null);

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
  }

  /** A window stays while its change is being saved, so a late answer cannot close another one. */
  const close = () => {
    if (!busy.current) setDialog(null);
  };
  const set = (key: string) => (event: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: event.target.value }));

  /** Send one change, once; reload what is shown when it is accepted. */
  async function send(call: Call, onError: (text: string) => void, done: string = copy.saved) {
    if (busy.current) return false;
    busy.current = true;
    setSaving(true);
    const result = await ipdSend(call.method, call.path, call.body);
    if (result.ok) {
      await reload();
      setFlash(done);
    } else {
      onError(ipdErrorMessage(result));
    }
    busy.current = false;
    setSaving(false);
    return result.ok;
  }

  async function submit(event: FormEvent<HTMLFormElement>, call: Call | string, done?: string) {
    event.preventDefault();
    if (typeof call === 'string') {
      setError(call);
      return;
    }
    setError(null);
    if (await send(call, setError, done)) setDialog(null);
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
        <PageHeader title={copy.title} description={copy.description} />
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
    call: () => Call | string,
    fields: ReactNode,
    label?: string,
    done?: () => string,
  ) => (
    <Modal narrow form title={title} onClose={close}>
      <form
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
    <SelectField label={wardCopy.gender} value={form.gender ?? 'ANYONE'} onChange={set('gender')}>
      {GENDERS.map((g) => (
        <option key={g} value={g}>
          {staffCopy.ipd.genders[g]}
        </option>
      ))}
    </SelectField>
  );

  const newWard = () => ({ categoryId: activeCategories[0]?.id ?? '', gender: 'ANYONE' });

  return (
    <div className="section-stack">
      <PageHeader title={copy.title} description={copy.description} />
      <div ref={messages} className="section-stack">
        {loadError ? <Alert tone="danger">{loadError}</Alert> : null}
        {dialog === null && flash ? <Alert tone="success">{flash}</Alert> : null}
        {dialog === null && error ? <Alert tone="danger">{error}</Alert> : null}
      </div>

      <div className="settings-columns">
        <section className="form-card section-stack" aria-label={cat.title}>
          <h2 className="type-label-strong">{cat.title}</h2>
          <p className="type-small text-muted-foreground">{cat.hint}</p>
          <div>
            <Button
              type="button"
              className="touch-target"
              onClick={() => open({ kind: 'category', category: null })}
            >
              {cat.add}
            </Button>
          </div>
          {setup.categories.length === 0 ? <p className="type-label">{cat.empty}</p> : null}
          <ul className="row-list">
            {setup.categories.map((c) => (
              <li key={c.id} aria-label={c.name} className="section-stack">
                <div className="cluster">
                  <strong className="type-label">{c.name}</strong>
                  <span className="type-label">
                    {c.ratePaise === null
                      ? cat.noRate
                      : fill(cat.perDay, { rate: formatPaise(c.ratePaise) })}
                  </span>
                  {c.active ? null : <Badge variant="neutral">{copy.inactive}</Badge>}
                </div>
                <p className="type-small text-muted-foreground">
                  {fill(cat.wards, { n: String(c.wardCount) })}
                  {c.next
                    ? ` · ${fill(cat.next, {
                        rate: formatPaise(c.next.ratePaise),
                        date: formatDateOnly(c.next.effectiveFrom),
                      })}`
                    : ''}
                </p>
                <div className="cluster">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`${c.name}: ${cat.changeRate}`}
                    onClick={() =>
                      open({ kind: 'rate', category: c }, { rate: '', effectiveFrom: setup.today })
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
                    variant="ghost"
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
                      variant="ghost"
                      disabled={saving}
                      aria-label={`${c.name}: ${copy.remove}`}
                      onClick={() => open({ kind: 'removeCategory', category: c })}
                    >
                      {copy.remove}
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="form-card section-stack" aria-label={amountCopy.title}>
          <h2 className="type-label-strong">{amountCopy.title}</h2>
          <p className="type-small text-muted-foreground">{amountCopy.hint}</p>
          <form
            className="section-stack"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const body: Record<string, number> = {};
              for (const [key] of AMOUNT_FIELDS) {
                const paise = parseRupeesToPaise(amounts[key] ?? '');
                if (paise === null) {
                  setAmountError(amountCopy.invalid);
                  return;
                }
                body[key] = paise;
              }
              setAmountError(null);
              setFlash(null);
              void send({ method: 'PUT', path: 'settings', body }, setAmountError);
            }}
          >
            {amountError ? <Alert tone="danger">{amountError}</Alert> : null}
            <fieldset disabled={saving} className="form-grid">
              {AMOUNT_FIELDS.map(([key, label]) => (
                <InputField
                  key={key}
                  label={amountCopy[label]}
                  inputMode="decimal"
                  value={amounts[key] ?? ''}
                  onChange={(e) => setAmounts((a) => ({ ...a, [key]: e.target.value }))}
                />
              ))}
            </fieldset>
            <div>
              <Button type="submit" disabled={saving} className="touch-target">
                {saving ? copy.saving : copy.save}
              </Button>
            </div>
          </form>
          {numberSeriesHref ? (
            <p className="type-small text-muted-foreground">
              {copy.ipNumberHint}{' '}
              <Link href={numberSeriesHref} className="underline">
                {copy.ipNumberLink}
              </Link>
            </p>
          ) : null}
        </section>
      </div>

      <section className="section-stack" aria-label={wardCopy.title}>
        <h2 className="type-label-strong">{wardCopy.title}</h2>
        <p className="type-small text-muted-foreground">{wardCopy.hint}</p>
        <div className="cluster">
          <Button
            type="button"
            className="touch-target"
            disabled={activeCategories.length === 0}
            onClick={() => open({ kind: 'ward', ward: null }, { ...newWard(), beds: '1' })}
          >
            {wardCopy.add}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="touch-target"
            disabled={activeCategories.length === 0}
            onClick={() => open({ kind: 'bulk' }, { ...newWard(), prefix: '', beds: '1' })}
          >
            {wardCopy.addMany}
          </Button>
        </div>
        {activeCategories.length === 0 ? (
          <p className="type-label">{wardCopy.noCategory}</p>
        ) : setup.wards.length === 0 ? (
          <p className="type-label">{wardCopy.empty}</p>
        ) : null}
        <div className="ipd-ward-grid">
          {setup.wards.map((w) => (
            <section key={w.id} className="form-card section-stack" aria-label={w.name}>
              <div className="cluster">
                <h3 className="type-label-strong">{w.name}</h3>
                <span className="type-small text-muted-foreground">
                  {categoryName(w.categoryId)}
                </span>
                {w.gender !== 'ANYONE' ? (
                  <Badge variant="neutral">{staffCopy.ipd.genders[w.gender]}</Badge>
                ) : null}
                {w.active ? null : <Badge variant="warning">{copy.inactive}</Badge>}
              </div>
              <ul className="ipd-bed-grid">
                {w.beds.map((b) => (
                  <li key={b.id}>
                    <Button
                      type="button"
                      size="sm"
                      variant={b.active ? 'outline' : 'ghost'}
                      aria-label={`${bedName(w.name, b.bedNo, w.beds.length)}${b.active ? '' : ` · ${copy.inactive}`}`}
                      onClick={() => open({ kind: 'bed', ward: w, bed: b })}
                    >
                      {fill(staffCopy.ipd.bedShort, { n: String(b.bedNo) })}
                      {b.active ? '' : ` · ${copy.inactive}`}
                    </Button>
                  </li>
                ))}
              </ul>
              <div className="cluster">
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
                  variant="ghost"
                  disabled={saving}
                  aria-label={`${w.name}: ${w.active ? copy.off : copy.on}`}
                  onClick={() =>
                    void act({ method: 'PUT', path: `wards/${w.id}`, body: { active: !w.active } })
                  }
                >
                  {w.active ? copy.off : copy.on}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`${w.name}: ${copy.remove}`}
                  onClick={() => open({ kind: 'removeWard', ward: w })}
                >
                  {copy.remove}
                </Button>
              </div>
            </section>
          ))}
        </div>
      </section>

      {dialog?.kind === 'category'
        ? modal(
            dialog.category ? cat.editTitle : cat.add,
            () => {
              if (dialog.category) {
                return {
                  method: 'PUT',
                  path: `categories/${dialog.category.id}`,
                  body: { name: form.name ?? '' },
                };
              }
              const ratePaise = money('rate');
              return ratePaise === null
                ? amountCopy.invalid
                : {
                    method: 'POST',
                    path: 'categories',
                    body: { name: form.name ?? '', ratePaise },
                  };
            },
            <>
              <InputField label={cat.name} value={form.name ?? ''} onChange={set('name')} />
              {dialog.category ? null : (
                <InputField
                  label={cat.rate}
                  inputMode="decimal"
                  value={form.rate ?? ''}
                  onChange={set('rate')}
                />
              )}
            </>,
          )
        : null}

      {dialog?.kind === 'rate'
        ? modal(
            fill(cat.rateTitle, { name: dialog.category.name }),
            () => {
              const ratePaise = money('rate');
              return ratePaise === null
                ? amountCopy.invalid
                : {
                    method: 'POST',
                    path: `categories/${dialog.category.id}/rates`,
                    body: { ratePaise, effectiveFrom: form.effectiveFrom ?? '' },
                  };
            },
            <>
              <InputField
                label={cat.rate}
                inputMode="decimal"
                value={form.rate ?? ''}
                onChange={set('rate')}
              />
              <InputField
                label={cat.from}
                type="date"
                min={setup.today}
                value={form.effectiveFrom ?? ''}
                onChange={set('effectiveFrom')}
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
              return dialog.ward
                ? { method: 'PUT', path: `wards/${dialog.ward.id}`, body }
                : { method: 'POST', path: 'wards', body: { ...body, beds: count('beds') } };
            },
            <>
              <InputField label={wardCopy.name} value={form.name ?? ''} onChange={set('name')} />
              {categorySelect}
              {genderSelect}
              {dialog.ward ? null : (
                <InputField
                  label={wardCopy.beds}
                  inputMode="numeric"
                  value={form.beds ?? ''}
                  onChange={set('beds')}
                />
              )}
            </>,
          )
        : null}

      {dialog?.kind === 'bulk'
        ? modal(
            wardCopy.addMany,
            () => ({
              method: 'POST',
              path: 'wards/bulk',
              body: {
                prefix: form.prefix ?? '',
                from: count('from'),
                to: count('to'),
                categoryId: form.categoryId ?? '',
                gender: form.gender ?? 'ANYONE',
                beds: count('beds'),
              },
            }),
            <>
              <InputField
                label={wardCopy.prefix}
                value={form.prefix ?? ''}
                onChange={set('prefix')}
              />
              <InputField
                label={wardCopy.from}
                inputMode="numeric"
                value={form.from ?? ''}
                onChange={set('from')}
              />
              <InputField
                label={wardCopy.to}
                inputMode="numeric"
                value={form.to ?? ''}
                onChange={set('to')}
              />
              {categorySelect}
              {genderSelect}
              <InputField
                label={wardCopy.bedsEach}
                inputMode="numeric"
                value={form.beds ?? ''}
                onChange={set('beds')}
              />
              {form.prefix && count('from') >= 1 && count('to') >= count('from') ? (
                <p className="type-label" role="status">
                  {fill(wardCopy.preview, {
                    first: `${form.prefix}${count('from')}`,
                    last: `${form.prefix}${count('to')}`,
                  })}
                </p>
              ) : null}
            </>,
            wardCopy.create,
            () => fill(wardCopy.created, { n: String(count('to') - count('from') + 1) }),
          )
        : null}

      {dialog?.kind === 'beds'
        ? modal(
            fill(wardCopy.addBedsTitle, { name: dialog.ward.name }),
            () => ({
              method: 'POST',
              path: `wards/${dialog.ward.id}/beds`,
              body: { count: count('count') },
            }),
            <InputField
              label={wardCopy.count}
              inputMode="numeric"
              value={form.count ?? ''}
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
              <Button type="button" variant="ghost" disabled={saving} onClick={close}>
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
