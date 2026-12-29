'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { InputField } from '@/components/ui/field';
import { refusalOf, useFieldErrors, type Refusal } from '@/components/ui/field-errors';
import { Modal } from '@/components/ui/modal';
import { SearchSelect } from '@/components/ui/search-select';
import { formatPaise, paiseToRupeesText, parseRupeesToPaise } from '@/config/money';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';
import { dayInZone, hospitalTimeZone } from '@/lib/format-datetime';
import { ipdGet, ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors, type FieldMap } from '@/lib/ipd/errors';
import type { MovableTest, ProcedureItem, ProcedureList, ProcedurePrices } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { formatDateOnly } from '@/lib/patients/format';

type Dialog =
  | { kind: 'add' }
  | { kind: 'rename'; item: ProcedureItem }
  | { kind: 'price'; item: ProcedureItem }
  | { kind: 'choose' }
  | { kind: 'confirm'; test: MovableTest }
  | null;

type Form = Record<string, string>;

/** The hospital's date of a moment, as a person reads it. */
const dateOf = (iso: string) => formatDateOnly(dayInZone(new Date(iso), hospitalTimeZone()));

/** The price history of one item, read when its window opens. */
function History({ id }: { id: string }) {
  const copy = staffCopy.ipd.setup.procedures;
  const [prices, setPrices] = useState<ProcedurePrices['items'] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void ipdGet<ProcedurePrices>(`procedure-items/${id}/prices`).then((result) => {
      if (!alive) return;
      if (result.ok) setPrices(result.data.items);
      else setError(ipdErrorMessage(result));
    });
    return () => {
      alive = false;
    };
  }, [id]);

  return (
    <>
      <p className="type-label-strong">{copy.history}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {prices === null ? (
        error ? null : (
          <p className="type-small">{copy.loading}</p>
        )
      ) : (
        <ul className="row-list">
          {prices.map((p) => (
            <li key={p.id} className="type-small">
              {fill(copy.historyLine, {
                price: formatPaise(p.amountPaise),
                date: dateOf(p.effectiveFrom),
              })}
              {p.createdByName ? ` · ${fill(copy.historyBy, { name: p.createdByName })}` : ''}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * Inpatient procedure items in IPD setup: add, rename while unused, switch off, price from a date, see the
 * prices, and move a lab test here. Shared by all branches, so only who sets up every branch changes them (the
 * API decides); nothing is ever deleted.
 */
export function ProcedureItems({ initial }: { initial: ProcedureList | null }) {
  const copy = staffCopy.ipd.setup.procedures;
  const setupCopy = staffCopy.ipd.setup;
  const lines = staffCopy.ipd.fieldErrors;
  const [list, setList] = useState(initial);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [form, setForm] = useState<Form>({});
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tests, setTests] = useState<MovableTest[]>([]);
  const [chosen, setChosen] = useState('');
  const busy = useRef(false);
  const lookUp = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fields = useFieldErrors();

  const load = useCallback(async () => {
    const result = await ipdGet<ProcedureList>('procedure-items');
    if (result.ok) {
      setList(result.data);
      setLoadError(null);
    } else {
      setLoadError(ipdErrorMessage(result));
    }
  }, []);

  useEffect(() => {
    if (!initial) void load();
    return () => clearTimeout(lookUp.current);
  }, [initial, load]);

  const searchTests = useCallback(async (typed: string) => {
    const query = typed ? `?q=${encodeURIComponent(typed)}` : '';
    const result = await ipdGet<{ items: MovableTest[] }>(`procedure-items/movable${query}`);
    if (result.ok) setTests(result.data.items);
    else setError(ipdErrorMessage(result));
  }, []);

  function typeSearch(typed: string) {
    clearTimeout(lookUp.current);
    lookUp.current = setTimeout(
      () => void searchTests(typed.trim()),
      opdWebConfig.testsSearchDebounceMs,
    );
  }

  function open(next: NonNullable<Dialog>, values: Form = {}) {
    setDialog(next);
    setForm(values);
    setError(null);
    setFlash(null);
    fields.show({});
  }

  /** A window stays while its change is being saved, so a late answer cannot close another one. */
  const close = () => {
    if (!busy.current) setDialog(null);
  };
  const set = (key: string) => (event: { target: { value: string } }) => {
    fields.clear(key);
    setForm((f) => ({ ...f, [key]: event.target.value }));
  };

  const fieldMap: FieldMap = {
    code: ['code', lines.name],
    name: ['name', lines.name],
    pricePaise: ['price', lines.price],
    effectiveFrom: ['effectiveFrom', lines.date],
  };

  /** Send one change, once, and read the list again. False when it was refused. */
  async function send(
    method: 'POST' | 'PUT',
    path: string,
    body: object,
    done: string = setupCopy.saved,
  ): Promise<boolean> {
    if (busy.current) return false;
    busy.current = true;
    setSaving(true);
    setError(null);
    fields.show({});
    const result = await ipdSend(method, path, body);
    if (result.ok) {
      await load();
      setFlash(done);
    } else {
      setError(ipdErrorMessage(result));
      fields.show(
        ipdFieldErrors(result, fieldMap, {
          CODE_USED: ['code', staffCopy.ipd.errors.conflicts.CODE_USED!],
          ITEM_USED: ['name', staffCopy.ipd.errors.conflicts.ITEM_USED!],
        }),
      );
      // what stopped it may show in the list now (an item used, an order waiting)
      await load();
    }
    busy.current = false;
    setSaving(false);
    return result.ok;
  }

  async function submit(
    event: FormEvent<HTMLFormElement>,
    call: { method: 'POST' | 'PUT'; path: string; body: object } | Refusal,
  ) {
    event.preventDefault();
    if ('message' in call) {
      setError(call.message);
      fields.show(call.fields);
      return;
    }
    if (await send(call.method, call.path, call.body)) setDialog(null);
  }

  const needed = staffCopy.ipd.errors.reasons.REQUIRED!;
  const blank = (key: string, line: string) =>
    !(form[key] ?? '').trim() && ([key, needed, line] as const);
  const badPrice = (key: string) =>
    !parseRupeesToPaise(form[key] ?? '') &&
    ([key, setupCopy.amounts.invalid, lines.price] as const);

  const formWindow = (
    title: string,
    call: () => { method: 'POST' | 'PUT'; path: string; body: object } | Refusal,
    body: ReactNode,
    after?: ReactNode,
  ) => (
    <Modal narrow form title={title} onClose={close}>
      <div className="section-stack">
        <form
          ref={fields.box}
          className="section-stack"
          noValidate
          onSubmit={(event) => void submit(event, call())}
        >
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <fieldset disabled={saving} className="section-stack">
            {body}
          </fieldset>
          <div className="settings-actions ipd-dialog-foot">
            <Button type="button" variant="outline" disabled={saving} onClick={close}>
              {setupCopy.cancel}
            </Button>
            <Button type="submit" disabled={saving} className="touch-target">
              {saving ? setupCopy.saving : setupCopy.save}
            </Button>
          </div>
        </form>
        {after}
      </div>
    </Modal>
  );

  const money = (key: string, label: string) => (
    <InputField
      label={label}
      inputMode="decimal"
      value={form[key] ?? ''}
      error={fields.errors[key]}
      onChange={set(key)}
    />
  );
  const startDate = (today: string) => (
    <DateTimePicker
      label={copy.from}
      min={today}
      value={form.effectiveFrom ?? ''}
      error={fields.errors.effectiveFrom}
      onChange={(value) => set('effectiveFrom')({ target: { value } })}
    />
  );

  const picked = tests.find((t) => t.id === chosen);
  const waitingLine = (n: number) =>
    n === 1 ? copy.waitingOne : fill(copy.waitingMany, { n: String(n) });

  const canEdit = list?.canEdit === true;
  return (
    <IpdCard
      title={copy.title}
      hint={copy.hint}
      actions={
        canEdit ? (
          <div className="settings-actions">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                open({ kind: 'choose' });
                setChosen('');
                void searchTests('');
              }}
            >
              {copy.move}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                open({ kind: 'add' }, { code: '', name: '', price: '', effectiveFrom: list.today })
              }
            >
              {copy.add}
            </Button>
          </div>
        ) : undefined
      }
    >
      {loadError ? (
        <>
          <Alert tone="danger">{loadError}</Alert>
          <div>
            <Button type="button" variant="outline" onClick={() => void load()}>
              {setupCopy.retry}
            </Button>
          </div>
        </>
      ) : null}
      {dialog === null && flash ? <Alert tone="success">{flash}</Alert> : null}
      {dialog === null && error ? <Alert tone="danger">{error}</Alert> : null}
      {!list ? (
        loadError ? null : (
          <p className="type-label">{copy.loading}</p>
        )
      ) : (
        <>
          {canEdit ? null : <p className="type-small text-muted-foreground">{copy.everyBranch}</p>}
          {list.items.length === 0 ? (
            <p className="type-label">{copy.empty}</p>
          ) : (
            <DataTable
              ariaLabel={copy.title}
              stackOnPhone
              stacksBelow="tight"
              rows={list.items}
              columns={[
                { id: 'code', header: copy.colCode, cell: (p) => p.code },
                {
                  id: 'name',
                  header: copy.colName,
                  cell: (p) => (
                    <>
                      <strong className="type-label-strong">{p.name}</strong>{' '}
                      {p.active ? null : <Badge variant="neutral">{setupCopy.inactive}</Badge>}
                    </>
                  ),
                },
                {
                  id: 'price',
                  header: copy.colPrice,
                  labelOnPhone: true,
                  cell: (p) => (
                    <>
                      <span>
                        {p.pricePaise === null ? copy.noPrice : formatPaise(p.pricePaise)}
                      </span>
                      {p.next ? (
                        <span className="type-small text-muted-foreground">
                          {' '}
                          {fill(copy.next, {
                            price: formatPaise(p.next.pricePaise),
                            date: dateOf(p.next.effectiveFrom),
                          })}
                        </span>
                      ) : null}
                    </>
                  ),
                },
                {
                  id: 'actions',
                  header: copy.colActions,
                  cell: (p) => (
                    <div className="row-actions row-actions-three">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`${p.name}: ${copy.price}`}
                        onClick={() =>
                          open(
                            { kind: 'price', item: p },
                            {
                              price: p.pricePaise === null ? '' : paiseToRupeesText(p.pricePaise),
                              effectiveFrom: list.today,
                            },
                          )
                        }
                      >
                        {copy.price}
                      </Button>
                      {canEdit && !p.used ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`${p.name}: ${copy.rename}`}
                          onClick={() => open({ kind: 'rename', item: p }, { name: p.name })}
                        >
                          {copy.rename}
                        </Button>
                      ) : null}
                      {canEdit ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={saving}
                          aria-label={`${p.name}: ${p.active ? setupCopy.off : setupCopy.on}`}
                          onClick={() => {
                            setFlash(null);
                            void send('PUT', `procedure-items/${p.id}`, { active: !p.active });
                          }}
                        >
                          {p.active ? setupCopy.off : setupCopy.on}
                        </Button>
                      ) : null}
                    </div>
                  ),
                },
              ]}
            />
          )}
          <p className="type-small text-muted-foreground">{copy.foot}</p>
        </>
      )}

      {dialog?.kind === 'add' && list
        ? formWindow(
            copy.addTitle,
            () =>
              refusalOf(
                blank('code', lines.name),
                blank('name', lines.name),
                badPrice('price'),
                blank('effectiveFrom', lines.date),
              ) ?? {
                method: 'POST',
                path: 'procedure-items',
                body: {
                  code: form.code?.trim() ?? '',
                  name: form.name ?? '',
                  pricePaise: parseRupeesToPaise(form.price ?? ''),
                  effectiveFrom: form.effectiveFrom ?? '',
                },
              },
            <div className="ipd-pair">
              <InputField
                label={copy.code}
                value={form.code ?? ''}
                error={fields.errors.code}
                onChange={set('code')}
              />
              <InputField
                label={copy.name}
                value={form.name ?? ''}
                error={fields.errors.name}
                onChange={set('name')}
              />
              {money('price', copy.amount)}
              {startDate(list.today)}
            </div>,
          )
        : null}

      {dialog?.kind === 'rename'
        ? formWindow(
            fill(copy.renameTitle, { name: dialog.item.name }),
            () =>
              refusalOf(blank('name', lines.name)) ?? {
                method: 'PUT',
                path: `procedure-items/${dialog.item.id}`,
                body: { name: form.name ?? '' },
              },
            <InputField
              label={copy.name}
              value={form.name ?? ''}
              error={fields.errors.name}
              onChange={set('name')}
            />,
          )
        : null}

      {dialog?.kind === 'price' && list ? (
        canEdit && dialog.item.active ? (
          formWindow(
            fill(copy.priceTitle, { name: dialog.item.name }),
            () =>
              refusalOf(badPrice('price'), blank('effectiveFrom', lines.date)) ?? {
                method: 'POST',
                path: `procedure-items/${dialog.item.id}/prices`,
                body: {
                  pricePaise: parseRupeesToPaise(form.price ?? ''),
                  effectiveFrom: form.effectiveFrom ?? '',
                },
              },
            <div className="ipd-pair">
              {money('price', copy.newPrice)}
              {startDate(list.today)}
            </div>,
            <History id={dialog.item.id} />,
          )
        ) : (
          <Modal narrow title={fill(copy.priceTitle, { name: dialog.item.name })} onClose={close}>
            <div className="section-stack">
              {canEdit ? (
                <p className="type-label">{staffCopy.ipd.errors.conflicts.ITEM_SWITCHED_OFF}</p>
              ) : null}
              <History id={dialog.item.id} />
              <div>
                <Button type="button" variant="outline" onClick={close}>
                  {copy.close}
                </Button>
              </div>
            </div>
          </Modal>
        )
      ) : null}

      {dialog?.kind === 'choose' ? (
        <Modal narrow form title={copy.moveTitle} onClose={close}>
          <form
            ref={fields.box}
            className="section-stack"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!picked) {
                setError(copy.needTest);
                fields.show({ test: copy.testNeeded });
                return;
              }
              open({ kind: 'confirm', test: picked });
            }}
          >
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <p className="type-small text-muted-foreground">{copy.moveHint}</p>
            <SearchSelect
              label={copy.labTest}
              value={chosen}
              placeholder={copy.chooseTest}
              error={fields.errors.test}
              options={tests.map((t) => ({
                value: t.id,
                label: fill(copy.testRow, { name: t.name, code: t.code }),
                search: `${t.name} ${t.code}`,
              }))}
              onSearch={typeSearch}
              onChange={(value) => {
                fields.clear('test');
                setError(null);
                setChosen(value);
              }}
            />
            <div className="settings-actions ipd-dialog-foot">
              <Button type="button" variant="outline" onClick={close}>
                {setupCopy.cancel}
              </Button>
              <Button type="submit" className="touch-target">
                {copy.continue}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {dialog?.kind === 'confirm' ? (
        <Modal narrow title={fill(copy.confirmTitle, { name: dialog.test.name })} onClose={close}>
          <div className="section-stack">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <p className="type-label">
              {fill(copy.confirmText, { name: dialog.test.name, code: dialog.test.code })}
            </p>
            <p className="type-label-strong">{copy.cannotUndo}</p>
            {dialog.test.waitingOrders > 0 ? (
              <Alert tone="danger">
                {`${waitingLine(dialog.test.waitingOrders)} ${copy.waitingDo}`}
              </Alert>
            ) : null}
            <div className="settings-actions ipd-dialog-foot">
              <Button type="button" variant="outline" disabled={saving} onClick={close}>
                {setupCopy.cancel}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={saving || dialog.test.waitingOrders > 0}
                className="touch-target"
                onClick={() => {
                  const { id, name } = dialog.test;
                  void send(
                    'POST',
                    `procedure-items/${id}/move`,
                    {},
                    fill(copy.moved, { name }),
                  ).then((ok) => {
                    if (ok) setDialog(null);
                  });
                }}
              >
                {saving ? setupCopy.saving : copy.confirm}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </IpdCard>
  );
}
