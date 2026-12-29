'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import {
  dayInZone,
  formatDate,
  hospitalDayBoundary,
  hospitalTimeZone,
} from '@/lib/format-datetime';
import { billingGet, billingSend } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { bpOfPercentText, inputOfPaise, paiseOfInput } from '@/lib/pharmacy/billing-format';
import type { Paged } from '@/lib/pharmacy/billing-types';
import { listMedicines } from '@/lib/pharmacy/client';
import type { OfferRow, OfferView } from '@/lib/pharmacy/offers-types';
import { NewIcon, PageActions } from '@/components/pharmacy/page-actions';
import { Panel } from '@/components/ui/panel';

const copy = staffCopy.pharmacy.billing.offers;
const paging = staffCopy.pagination;

const discountText = (o: Pick<OfferRow, 'kind' | 'value'>) =>
  o.kind === 'PERCENT'
    ? copy.percentOff.replace('{n}', String(o.value / 100))
    : copy.amountOff.replace('{amount}', formatPaise(o.value));

/** The Offers tab (admin): list, add, change, switch off. An offer that was used keeps its kind, amount and targets. */
export function OffersScreen({ initial }: { initial: Paged<OfferRow> | null }) {
  const [data, setData] = useState<Paged<OfferRow> | null>(initial);
  const [error, setError] = useState<string | null>(initial ? null : copy.loadError);
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const first = useRef(true);

  const load = useCallback(async () => {
    const res = await billingGet<Paged<OfferRow>>('offers', { active: active || undefined, page });
    if (!res.ok) {
      setError(billingErrorMessage(res));
      return;
    }
    setError(null);
    setData(res.data);
  }, [active, page]);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (initial) return;
    }
    void load();
  }, [load, initial]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const columns: DataTableColumn<OfferRow>[] = [
    {
      id: 'name',
      header: copy.columns.name,
      cell: (r) => <span className="font-medium">{r.name}</span>,
    },
    { id: 'discount', header: copy.columns.discount, cell: (r) => discountText(r) },
    {
      id: 'when',
      header: copy.columns.when,
      hideOnPhone: true,
      cell: (r) =>
        copy.validRange
          .replace('{from}', formatDate(r.validFrom))
          .replace('{to}', formatDate(r.validTo)),
    },
    {
      id: 'how',
      header: copy.columns.how,
      hideOnPhone: true,
      cell: (r) =>
        r.mode === 'COUPON' ? copy.coupon.replace('{code}', r.couponCode ?? '') : copy.automatic,
    },
    {
      id: 'status',
      header: copy.columns.status,
      cell: (r) => (
        <Badge variant={r.active ? 'success' : 'neutral'}>{r.active ? copy.on : copy.off}</Badge>
      ),
    },
    {
      id: 'edit',
      header: '',
      cell: (r) => (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setEditing(r.id)}
          data-testid="pb-offer-edit"
        >
          {copy.edit}
        </Button>
      ),
    },
  ];

  return (
    <Panel title={copy.title} hint={copy.hint} table testId="pb-offers">
      <PageActions>
        <Button type="button" onClick={() => setEditing('new')} data-testid="pb-offer-add">
          <NewIcon />
          {copy.add}
        </Button>
      </PageActions>
      <div className="ph-panel-body">
        <FilterTabs
          label={copy.filterLabel}
          value={active}
          onChange={(v) => {
            setActive(v);
            setPage(1);
          }}
          items={[
            { value: '', label: copy.filterAll },
            { value: 'yes', label: copy.filterOn },
            { value: 'no', label: copy.filterOff },
          ]}
        />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {data && data.items.length === 0 ? (
          <p className="type-small text-muted-foreground">{copy.empty}</p>
        ) : data ? (
          <DataTable columns={columns} rows={data.items} ariaLabel={copy.title} stackOnPhone />
        ) : null}
        <Pagination
          page={page}
          totalPages={totalPages}
          total={data?.total ?? 0}
          previousLabel={paging.previous}
          nextLabel={paging.next}
          pageOfLabel={paging.pageOf}
          totalLabel={paging.total}
          onPrevious={() => setPage((p) => Math.max(1, p - 1))}
          onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
        />
        {editing ? (
          <OfferForm
            id={editing === 'new' ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              void load();
            }}
          />
        ) : null}
      </div>
    </Panel>
  );
}

type Picked = { id: string; name: string };

function OfferForm({
  id,
  onClose,
  onSaved,
}: {
  id: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const f = copy.form;
  const [loaded, setLoaded] = useState(id === null);
  const [view, setView] = useState<OfferView | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'PERCENT' | 'AMOUNT'>('PERCENT');
  const [percent, setPercent] = useState('');
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [appliesTo, setAppliesTo] = useState<'ALL' | 'ITEMS' | 'CATEGORIES'>('ALL');
  const [items, setItems] = useState<Picked[]>([]);
  const [keptIds, setKeptIds] = useState<string[]>([]);
  const [forms, setForms] = useState('');
  const [mode, setMode] = useState<'AUTO' | 'COUPON'>('AUTO');
  const [coupon, setCoupon] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [maxPer, setMaxPer] = useState('');
  const [minBill, setMinBill] = useState('');
  const [active, setActive] = useState(true);
  const [find, setFind] = useState('');
  const [found, setFound] = useState<Picked[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void billingGet<OfferView>(`offers/${id}`, undefined, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        setError(billingErrorMessage(res));
        return;
      }
      const o = res.data;
      setView(o);
      setName(o.name);
      setKind(o.kind);
      if (o.kind === 'PERCENT') setPercent(String(o.value / 100));
      else setAmount(inputOfPaise(o.value));
      setFrom(dayInZone(new Date(o.validFrom), hospitalTimeZone()));
      setTo(dayInZone(new Date(o.validTo), hospitalTimeZone()));
      setAppliesTo(o.appliesTo);
      setKeptIds(o.medicineIds);
      setForms(o.categories.join(', '));
      setMode(o.mode);
      setCoupon(o.couponCode ?? '');
      setMaxUses(o.maxUses === null ? '' : String(o.maxUses));
      setMaxPer(o.maxPerCustomer === null ? '' : String(o.maxPerCustomer));
      setMinBill(o.minBillPaise === null ? '' : inputOfPaise(o.minBillPaise));
      setActive(o.active);
      setLoaded(true);
    });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    const term = find.trim();
    if (term.length < 2) {
      setFound(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      void listMedicines({
        q: term,
        active: 'true',
        schedule: '',
        branchEnabled: '',
        branchId: '',
        page: 1,
      }).then((r) => {
        if (live)
          setFound(
            r.ok ? r.data.items.map((m) => ({ id: m.id, name: `${m.name} (${m.code})` })) : [],
          );
      });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [find]);

  const locked = (view?.uses ?? 0) > 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setField(null);
    const value = kind === 'PERCENT' ? bpOfPercentText(percent) : paiseOfInput(amount);
    if (value === null || value < 1) {
      setError(kind === 'PERCENT' ? f.badPercent : f.badAmount);
      setField('value');
      return;
    }
    if (from === '' || to === '') {
      setError(f.datesNeeded);
      setField('validFrom');
      return;
    }
    const medicineIds = [...new Set([...keptIds, ...items.map((i) => i.id)])];
    const categories = forms
      .split(',')
      .map((x) => x.trim())
      .filter((x) => x !== '');
    if (
      (appliesTo === 'ITEMS' && medicineIds.length === 0) ||
      (appliesTo === 'CATEGORIES' && categories.length === 0)
    ) {
      setError(f.pickTargets);
      return;
    }
    const money = (text: string) => (text.trim() === '' ? null : paiseOfInput(text));
    const whole = (text: string) =>
      text.trim() === '' ? null : /^\d{1,8}$/.test(text.trim()) ? Number(text) : -1;
    setBusy(true);
    const body = {
      name,
      kind,
      value,
      validFrom: hospitalDayBoundary(from, 'start'),
      validTo: hospitalDayBoundary(to, 'end'),
      appliesTo,
      ...(appliesTo === 'ITEMS' ? { medicineIds } : {}),
      ...(appliesTo === 'CATEGORIES' ? { categories } : {}),
      mode,
      ...(mode === 'COUPON' ? { couponCode: coupon.trim() } : {}),
      maxUses: whole(maxUses),
      maxPerCustomer: whole(maxPer),
      minBillPaise: money(minBill),
      active,
    };
    const res = id
      ? await billingSend('PUT', `offers/${id}`, body)
      : await billingSend('POST', 'offers', body);
    setBusy(false);
    if (!res.ok) {
      setError(billingErrorMessage(res));
      setField(res.field ?? null);
      return;
    }
    onSaved();
  }

  const bad = (key: string) => (field === key ? (error ?? undefined) : undefined);
  return (
    <Modal
      wide
      title={id ? f.editTitle.replace('{name}', view?.name ?? '') : f.addTitle}
      onClose={onClose}
      form
    >
      {!loaded ? (
        error ? (
          <Alert tone="danger">{error}</Alert>
        ) : null
      ) : (
        <form onSubmit={submit} className="section-stack" data-testid="pb-offer-form">
          {locked && view ? (
            <Alert tone="info">
              {f.used
                .replace('{n}', String(view.uses))
                .replace('{amount}', formatPaise(view.discountGivenPaise))}
            </Alert>
          ) : null}
          <div className="pb-fields">
            <InputField
              label={f.name}
              value={name}
              maxLength={80}
              required
              onChange={(e) => setName(e.target.value)}
              error={bad('name')}
            />
            <SelectField
              label={f.kind}
              value={kind}
              disabled={locked}
              onChange={(e) => setKind(e.target.value as 'PERCENT' | 'AMOUNT')}
            >
              <option value="PERCENT">{f.kindPercent}</option>
              <option value="AMOUNT">{f.kindAmount}</option>
            </SelectField>
            {kind === 'PERCENT' ? (
              <InputField
                label={f.percent}
                inputMode="decimal"
                value={percent}
                disabled={locked}
                onChange={(e) => setPercent(e.target.value)}
                error={bad('value')}
                data-testid="pb-offer-percent"
              />
            ) : (
              <InputField
                label={f.amount}
                inputMode="decimal"
                value={amount}
                disabled={locked}
                onChange={(e) => setAmount(e.target.value)}
                error={bad('value')}
                data-testid="pb-offer-amount"
              />
            )}
          </div>
          <div className="pb-fields">
            <InputField
              label={f.from}
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              error={bad('validFrom')}
              data-testid="pb-offer-from"
            />
            <InputField
              label={f.to}
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              error={bad('validTo')}
              hint={f.daysHint}
              data-testid="pb-offer-to"
            />
          </div>
          <div className="pb-fields">
            <SelectField
              label={f.appliesTo}
              value={appliesTo}
              disabled={locked}
              onChange={(e) => setAppliesTo(e.target.value as 'ALL' | 'ITEMS' | 'CATEGORIES')}
            >
              <option value="ALL">{f.appliesAll}</option>
              <option value="ITEMS">{f.appliesItems}</option>
              <option value="CATEGORIES">{f.appliesForms}</option>
            </SelectField>
            <SelectField
              label={f.mode}
              value={mode}
              disabled={locked}
              onChange={(e) => setMode(e.target.value as 'AUTO' | 'COUPON')}
            >
              <option value="AUTO">{f.modeAuto}</option>
              <option value="COUPON">{f.modeCoupon}</option>
            </SelectField>
          </div>
          {appliesTo === 'ITEMS' && !locked ? (
            <div className="pb-find">
              <SearchBox
                label={f.findMedicine}
                placeholder={f.findMedicine}
                value={find}
                onChange={(e) => setFind(e.target.value)}
                data-testid="pb-offer-find"
              />
              {found ? (
                <ul className="pb-results" aria-label={f.findMedicine}>
                  {found.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        className="pb-result"
                        onClick={() => {
                          setItems((l) => (l.some((x) => x.id === m.id) ? l : [...l, m]));
                          setFound(null);
                          setFind('');
                        }}
                      >
                        <span className="pb-result-name">{m.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {appliesTo === 'ITEMS' ? (
            <ul className="pb-chips" aria-label={f.appliesItems}>
              {keptIds.length > 0 ? (
                <li className="pb-chip" data-tone="line">
                  {keptIds.length}
                </li>
              ) : null}
              {items.map((m) => (
                <li key={m.id} className="pb-chip" data-tone="blue">
                  {m.name}{' '}
                  {locked ? null : (
                    <button
                      type="button"
                      aria-label={f.removeMedicine.replace('{name}', m.name)}
                      onClick={() => setItems((l) => l.filter((x) => x.id !== m.id))}
                    >
                      ×
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          {appliesTo === 'CATEGORIES' ? (
            <InputField
              label={f.forms}
              hint={f.formsHint}
              value={forms}
              disabled={locked}
              onChange={(e) => setForms(e.target.value)}
              error={bad('categories')}
            />
          ) : null}
          {mode === 'COUPON' ? (
            <InputField
              label={f.couponCode}
              hint={f.couponHint}
              value={coupon}
              maxLength={30}
              disabled={locked}
              onChange={(e) => setCoupon(e.target.value)}
              error={bad('couponCode')}
              data-testid="pb-offer-coupon"
            />
          ) : null}
          <p className="type-small text-muted-foreground">{f.limitsHint}</p>
          <div className="pb-fields">
            <InputField
              label={f.maxUses}
              inputMode="numeric"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              error={bad('maxUses')}
              data-testid="pb-offer-maxuses"
            />
            <InputField
              label={f.maxPerCustomer}
              inputMode="numeric"
              value={maxPer}
              onChange={(e) => setMaxPer(e.target.value)}
              error={bad('maxPerCustomer')}
            />
            <InputField
              label={f.minBill}
              inputMode="decimal"
              value={minBill}
              onChange={(e) => setMinBill(e.target.value)}
              error={bad('minBillPaise')}
            />
          </div>
          <label className="kit-choice">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              data-testid="pb-offer-active"
            />
            <span className="kit-choice-text">
              <span>{f.active}</span>
            </span>
          </label>
          {error && !field ? <Alert tone="danger">{error}</Alert> : null}
          {error &&
          field &&
          ![
            'name',
            'value',
            'validFrom',
            'validTo',
            'categories',
            'couponCode',
            'maxUses',
            'maxPerCustomer',
            'minBillPaise',
          ].includes(field) ? (
            <Alert tone="danger">{error}</Alert>
          ) : null}
          <div className="ph-dialog-foot">
            <Button type="button" variant="outline" onClick={onClose}>
              {f.cancel}
            </Button>
            <Button type="submit" disabled={busy} data-testid="pb-offer-save">
              {f.save}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
