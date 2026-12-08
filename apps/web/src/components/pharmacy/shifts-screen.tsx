'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { billingGet, billingSend } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { paiseOfInput, timeText } from '@/lib/pharmacy/billing-format';
import type { CounterRow, Paged } from '@/lib/pharmacy/billing-types';
import type { ShiftRow, ShiftView } from '@/lib/pharmacy/shifts-types';

const copy = staffCopy.pharmacy.billing.shifts;
const paging = staffCopy.pagination;

/**
 * The Shifts tab. A person who bills sees their own shift (open it, see what the system expects in the drawer, close it
 * with the counted money); a person who reviews sees every shift of the branch and can close someone else's.
 */
export function ShiftsScreen({
  initialMine,
  initialList,
  counters,
  canUse,
  canReview,
}: {
  initialMine: ShiftView | null;
  initialList: Paged<ShiftRow> | null;
  counters: CounterRow[];
  canUse: boolean;
  canReview: boolean;
}) {
  const [mine, setMine] = useState<ShiftView | null>(initialMine);
  const [list, setList] = useState<Paged<ShiftRow> | null>(initialList);
  const [error, setError] = useState<string | null>(initialList ? null : copy.loadError);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [closing, setClosing] = useState<string | null>(null);
  const [seeing, setSeeing] = useState<string | null>(null);
  const [freeCounters, setFreeCounters] = useState(counters);

  const reloadMine = useCallback(async () => {
    if (!canUse) return;
    const res = await billingGet<ShiftView>('shifts/current');
    if (res.ok) setMine(res.data);
    const cs = await billingGet<{ items: CounterRow[] }>('counters');
    if (cs.ok) setFreeCounters(cs.data.items);
  }, [canUse]);
  const reloadList = useCallback(
    async (signal?: AbortSignal) => {
      const res = await billingGet<Paged<ShiftRow>>(
        'shifts',
        { status: status || undefined, page },
        signal,
      );
      if (signal?.aborted) return;
      if (!res.ok) {
        setError(billingErrorMessage(res));
        return;
      }
      setError(null);
      setList(res.data);
    },
    [status, page],
  );
  useEffect(() => {
    const controller = new AbortController();
    void reloadList(controller.signal);
    return () => controller.abort();
  }, [reloadList]);

  const totalPages = list ? Math.max(1, Math.ceil(list.total / list.pageSize)) : 1;
  const columns: DataTableColumn<ShiftRow>[] = [
    ...(canReview
      ? [{ id: 'who', header: copy.list.columns.who, cell: (r: ShiftRow) => r.userName ?? '' }]
      : []),
    {
      id: 'counter',
      header: copy.list.columns.counter,
      hideOnPhone: true,
      cell: (r) => r.counterName ?? '',
    },
    { id: 'opened', header: copy.list.columns.opened, cell: (r) => formatDateAndTime(r.openedAt) },
    {
      id: 'closed',
      header: copy.list.columns.closed,
      hideOnPhone: true,
      cell: (r) => (r.closedAt ? formatDateAndTime(r.closedAt) : ''),
    },
    {
      id: 'status',
      header: copy.list.columns.status,
      cell: (r) => (
        <Badge variant={r.status === 'OPEN' ? 'navy' : 'neutral'}>
          {r.status === 'OPEN' ? copy.list.openWord : copy.list.closedWord}
        </Badge>
      ),
    },
    {
      id: 'difference',
      header: copy.list.columns.difference,
      hideOnPhone: true,
      cell: (r) => (r.differencePaise === null ? '' : formatPaise(r.differencePaise)),
    },
    {
      id: 'actions',
      header: '',
      cell: (r) => (
        <div className="flex flex-wrap gap-[var(--sp-2)]">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSeeing(r.id)}
            data-testid="pb-shift-see"
          >
            {copy.list.see}
          </Button>
          {r.status === 'OPEN' && canReview ? (
            <Button
              type="button"
              size="sm"
              onClick={() => setClosing(r.id)}
              data-testid="pb-shift-close-other"
            >
              {copy.list.closeIt}
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <section className="section-stack" aria-labelledby="pb-shifts-title" data-testid="pb-shifts">
      <div>
        <h2 id="pb-shifts-title" className="type-section-title">
          {copy.title}
        </h2>
        <p className="type-small text-muted-foreground">{copy.hint}</p>
      </div>
      {canUse ? (
        <MyShift
          shift={mine}
          counters={freeCounters}
          onChanged={() => {
            void reloadMine();
            void reloadList();
          }}
          onClose={(id) => setClosing(id)}
        />
      ) : null}
      <div>
        <h3 className="type-label">{canReview ? copy.list.title : copy.list.myTitle}</h3>
        {canReview ? (
          <FilterTabs
            label={copy.list.columns.status}
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            items={[
              { value: '', label: copy.list.filterAll },
              { value: 'OPEN', label: copy.list.filterOpen },
              { value: 'CLOSED', label: copy.list.filterClosed },
            ]}
          />
        ) : null}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {list && list.items.length === 0 ? (
        <p className="type-small text-muted-foreground">{copy.list.empty}</p>
      ) : list ? (
        <DataTable columns={columns} rows={list.items} ariaLabel={copy.list.title} stackOnPhone />
      ) : null}
      <Pagination
        page={page}
        totalPages={totalPages}
        total={list?.total ?? 0}
        previousLabel={paging.previous}
        nextLabel={paging.next}
        pageOfLabel={paging.pageOf}
        totalLabel={paging.total}
        onPrevious={() => setPage((p) => Math.max(1, p - 1))}
        onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
      />
      {closing ? (
        <CloseDialog
          id={closing}
          onCancel={() => setClosing(null)}
          onClosed={() => {
            setClosing(null);
            void reloadMine();
            void reloadList();
          }}
        />
      ) : null}
      {seeing ? <ShiftDetail id={seeing} onClose={() => setSeeing(null)} /> : null}
    </section>
  );
}

function MyShift({
  shift,
  counters,
  onChanged,
  onClose,
}: {
  shift: ShiftView | null;
  counters: CounterRow[];
  onChanged: () => void;
  onClose: (id: string) => void;
}) {
  const m = copy.mine;
  const free = counters.filter((c) => c.active && !c.busy);
  const [counterId, setCounterId] = useState('');
  const [float, setFloat] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function open() {
    const cents = paiseOfInput(float);
    if (!counterId || cents === null) {
      setError(staffCopy.pharmacy.billing.counter.pay.badAmount);
      return;
    }
    setBusy(true);
    setError(null);
    const res = await billingSend('POST', 'shifts/open', { counterId, openingFloatPaise: cents });
    setBusy(false);
    if (!res.ok) {
      setError(billingErrorMessage(res));
      return;
    }
    onChanged();
  }

  if (shift?.id) {
    return (
      <section className="pb-panel" aria-label={m.title} data-testid="pb-my-shift">
        <h3 className="type-label">{m.title}</h3>
        <p>
          <Badge variant="navy">{copy.list.openWord}</Badge>{' '}
          {m.openSince
            .replace('{time}', shift.openedAt ? timeText(shift.openedAt) : '')
            .replace('{counter}', shift.counterName ?? '')}
        </p>
        <dl className="pb-facts">
          <div>
            <dt>{m.float}</dt>
            <dd>{formatPaise(shift.openingFloatPaise ?? 0)}</dd>
          </div>
          <div>
            <dt>{m.bills}</dt>
            <dd data-testid="pb-shift-bills">{shift.billCount ?? 0}</dd>
          </div>
          <div>
            <dt>{m.billed}</dt>
            <dd>{formatPaise(shift.billedPaise ?? 0)}</dd>
          </div>
          <div>
            <dt>{m.collected}</dt>
            <dd>{formatPaise(shift.collectedPaise ?? 0)}</dd>
          </div>
        </dl>
        {shift.expectedNow && shift.expectedNow.length > 0 ? (
          <div>
            <p className="type-label">{m.expected}</p>
            <ul className="pb-facts-list" data-testid="pb-shift-expected">
              {shift.expectedNow.map((e) => (
                <li key={e.paymentModeId}>
                  {e.modeName}: {formatPaise(e.expectedPaise)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div>
          <Button
            type="button"
            onClick={() => onClose(shift.id!)}
            data-testid="pb-shift-close-mine"
          >
            {m.close}
          </Button>
        </div>
      </section>
    );
  }
  return (
    <section className="pb-panel" aria-label={m.title} data-testid="pb-my-shift-none">
      <h3 className="type-label">{m.title}</h3>
      <p className="type-small text-muted-foreground">{m.none}</p>
      {free.length === 0 ? (
        <p className="type-small text-muted-foreground">{m.noCounters}</p>
      ) : (
        <div className="pb-fields">
          <SelectField
            label={m.counter}
            value={counterId}
            onChange={(e) => setCounterId(e.target.value)}
            data-testid="pb-shifts-counter"
          >
            <option value="">{m.chooseCounter}</option>
            {free.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <InputField
            label={m.floatLabel}
            inputMode="decimal"
            value={float}
            onChange={(e) => setFloat(e.target.value)}
          />
          <div className="flex items-end">
            <Button
              type="button"
              disabled={busy || !counterId}
              onClick={() => void open()}
              data-testid="pb-shifts-open"
            >
              {m.open}
            </Button>
          </div>
        </div>
      )}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </section>
  );
}

function CloseDialog({
  id,
  onCancel,
  onClosed,
}: {
  id: string;
  onCancel: () => void;
  onClosed: () => void;
}) {
  const c = copy.close;
  const [shift, setShift] = useState<ShiftView | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void billingGet<ShiftView>(`shifts/${id}`, undefined, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) setError(billingErrorMessage(res));
      else setShift(res.data);
    });
    return () => controller.abort();
  }, [id]);

  const modes = shift?.expectedNow ?? [];
  const rows = modes.map((m) => {
    const t = (texts[m.paymentModeId] ?? '').trim();
    const counted = t === '' ? null : paiseOfInput(t);
    return { m, t, counted };
  });
  const bad = rows.some((r) => r.t !== '' && r.counted === null);
  const missing = rows.some((r) => r.m.expectedPaise !== 0 && r.t === '');
  const different = rows.some((r) => r.counted !== null && r.counted !== r.m.expectedPaise);

  async function confirm() {
    if (bad || missing) {
      setError(bad ? c.badAmount : c.missing);
      return;
    }
    if (different && reason.trim() === '') {
      setError(c.reasonNeeded);
      return;
    }
    setBusy(true);
    setError(null);
    const res = await billingSend('POST', `shifts/${id}/close`, {
      counts: rows
        .filter((r) => r.counted !== null)
        .map((r) => ({ paymentModeId: r.m.paymentModeId, countedPaise: r.counted })),
      ...(different ? { differenceReason: reason.trim() } : {}),
    });
    setBusy(false);
    if (!res.ok) {
      setError(billingErrorMessage(res));
      return;
    }
    onClosed();
  }

  return (
    <Modal title={c.title.replace('{name}', shift?.userName ?? '')} onClose={onCancel}>
      <div className="section-stack" data-testid="pb-shift-close">
        <p className="type-small text-muted-foreground">{c.hint}</p>
        {modes.length === 0 && shift ? <p className="type-small">{c.nothing}</p> : null}
        {rows.map(({ m, counted }) => (
          <div key={m.paymentModeId} className="pb-close-row">
            <InputField
              label={c.count.replace('{mode}', m.modeName ?? '')}
              inputMode="decimal"
              value={texts[m.paymentModeId] ?? ''}
              data-testid={`pb-count-${m.modeName}`}
              hint={c.expected.replace('{amount}', formatPaise(m.expectedPaise))}
              onChange={(e) => setTexts((t) => ({ ...t, [m.paymentModeId]: e.target.value }))}
            />
            {counted !== null ? (
              <Badge variant={counted === m.expectedPaise ? 'navy' : 'info'}>
                {counted === m.expectedPaise
                  ? c.same
                  : c.difference.replace('{amount}', formatPaise(counted - m.expectedPaise))}
              </Badge>
            ) : null}
          </div>
        ))}
        {different ? (
          <InputField
            label={c.reason}
            value={reason}
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
            data-testid="pb-shift-reason"
          />
        ) : null}
        {error ? (
          <div data-testid="pb-shift-close-error">
            <Alert tone="danger">{error}</Alert>
          </div>
        ) : null}
        <div className="flex flex-wrap justify-end gap-[var(--sp-3)]">
          <Button type="button" variant="outline" onClick={onCancel}>
            {c.cancel}
          </Button>
          <Button
            type="button"
            disabled={busy || !shift}
            onClick={() => void confirm()}
            data-testid="pb-shift-close-confirm"
          >
            {busy ? c.busy : c.confirm}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ShiftDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const d = copy.detail;
  const [shift, setShift] = useState<ShiftView | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void billingGet<ShiftView>(`shifts/${id}`, undefined, controller.signal).then((res) => {
      if (!controller.signal.aborted && res.ok) setShift(res.data);
    });
    return () => controller.abort();
  }, [id]);
  return (
    <Modal title={d.title.replace('{name}', shift?.userName ?? '')} onClose={onClose}>
      {shift ? (
        <div className="section-stack" data-testid="pb-shift-detail">
          <p>
            {formatDateAndTime(shift.openedAt)} · {shift.counterName} ·{' '}
            {d.float.replace('{amount}', formatPaise(shift.openingFloatPaise ?? 0))}
          </p>
          <p>
            {d.bills
              .replace('{n}', String(shift.billCount ?? 0))
              .replace('{billed}', formatPaise(shift.billedPaise ?? 0))
              .replace('{collected}', formatPaise(shift.collectedPaise ?? 0))}
          </p>
          {shift.counts && shift.counts.length > 0 ? (
            <>
              <h3 className="type-label">{d.counts}</h3>
              <DataTable
                ariaLabel={d.counts}
                stackOnPhone
                rows={shift.counts.map((x) => ({ ...x, id: x.paymentModeId }))}
                columns={[
                  { id: 'mode', header: d.mode, cell: (x) => x.modeName ?? '' },
                  { id: 'exp', header: d.expected, cell: (x) => formatPaise(x.expectedPaise) },
                  { id: 'cnt', header: d.counted, cell: (x) => formatPaise(x.countedPaise) },
                  { id: 'diff', header: d.difference, cell: (x) => formatPaise(x.differencePaise) },
                ]}
              />
            </>
          ) : null}
          {shift.differenceReason ? (
            <p data-testid="pb-shift-reason-shown">
              {d.reason.replace('{reason}', shift.differenceReason)}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>
              {d.close}
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
