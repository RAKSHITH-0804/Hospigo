'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useBedChange } from '@/components/ipd/bed-dialogs';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable } from '@/components/ui/data-table';
import { InputField } from '@/components/ui/field';
import { refusalOf } from '@/components/ui/field-errors';
import { Modal } from '@/components/ui/modal';
import { SearchSelect, type SearchOption } from '@/components/ui/search-select';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { ipdGet, ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors } from '@/lib/ipd/errors';
import { IPD_ROUTE_BASE, type IpdOrderRow, type OrderItem, type OrdersView } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { newIdempotencyKey } from '@/lib/opd/client';

/** The refusals that a person may answer with "Order anyway". */
const CONFIRMABLE = new Set([
  'ALREADY_ORDERED',
  'IN_TALLY',
  'PAID_AT_COUNTER',
  'WAITING_AT_OPD',
  'SCAN_PART_REFUNDED',
]);

const STATUS_TONE: Record<string, BadgeVariant> = {
  WAITING: 'neutral',
  IN_PROGRESS: 'info',
  DONE: 'success',
  REPORT_READY: 'success',
  NOT_DONE: 'warning',
  CANCELLED: 'neutral',
};

const copy = () => staffCopy.ipd.orders;

/** What is already there for an item, one line each. */
function warningsOf(item: OrderItem): string[] {
  const words = copy();
  return [
    item.paidScanBill ? fill(words.warnPaidScan, { name: item.name, bill: item.paidScanBill }) : '',
    item.partRefundedScanBill
      ? fill(words.warnPartRefundedScan, { name: item.name, bill: item.partRefundedScanBill })
      : '',
    item.alreadyOrdered ? fill(words.warnOrdered, { name: item.name }) : '',
    item.inTally ? fill(words.warnTally, { name: item.name }) : '',
    item.paidTestBill ? fill(words.warnPaidTest, { name: item.name, bill: item.paidTestBill }) : '',
    item.waitingOpd ? fill(words.warnWaitingOpd, { name: item.name }) : '',
  ].filter(Boolean);
}

/** The doctor, the note and the emergency flag: the same for a new order and a move. */
function useOrderFields(view: OrdersView | null) {
  const [doctor, setDoctor] = useState('');
  const [note, setNote] = useState('');
  const [emergency, setEmergency] = useState(false);
  const doctors = view?.doctors ?? [];
  // the person's own name when they are a doctor here, else the treating doctor
  const preset = [doctor, view?.myDoctorId, view?.consultantId].find(
    (id) => id && doctors.some((d) => d.id === id),
  );
  const doctorId = preset ?? '';
  const needsNote = doctorId !== view?.myDoctorId;
  return { doctors, doctorId, setDoctor, note, setNote, needsNote, emergency, setEmergency };
}

function OrderFields({
  state,
  errors,
  clear,
}: {
  state: ReturnType<typeof useOrderFields>;
  errors: Record<string, string | undefined>;
  clear: (field: string) => void;
}) {
  const words = copy();
  return (
    <>
      <div className="form-grid">
        <SearchSelect
          label={words.doctor}
          value={state.doctorId}
          options={state.doctors.map((d) => ({ value: d.id, label: d.name }))}
          placeholder={words.choose}
          error={errors.doctorId}
          onChange={(value) => {
            clear('doctorId');
            state.setDoctor(value);
          }}
        />
        <InputField
          label={words.note}
          hint={words.noteHint}
          value={state.note}
          maxLength={300}
          autoComplete="off"
          error={errors.note}
          onChange={(e) => {
            clear('note');
            state.setNote(e.target.value);
          }}
        />
      </div>
      <Checkbox
        label={words.emergency}
        checked={state.emergency}
        onChange={(e) => state.setEmergency(e.target.checked)}
      />
    </>
  );
}

/** Tests and scans for one admission, several at once. */
export function OrderDialog({
  admissionId,
  onClose,
  onDone,
}: {
  admissionId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const words = copy();
  const [items, setItems] = useState<OrderItem[]>([]);
  const [view, setView] = useState<OrdersView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [askAnyway, setAskAnyway] = useState(false);
  const fields = useOrderFields(view);
  const key = useRef(newIdempotencyKey());
  const change = useBedChange(onDone, (refused) => {
    if (refused.reason && CONFIRMABLE.has(refused.reason)) setAskAnyway(true);
    return ipdFieldErrors(refused, {
      doctorId: ['doctorId', staffCopy.ipd.fieldErrors.doctor],
      note: ['note', words.noteLine],
    });
  });
  const close = () => change.close(onClose);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      ipdGet<{ items: OrderItem[] }>(`admissions/${admissionId}/order-items`),
      ipdGet<OrdersView>(`admissions/${admissionId}/orders`),
    ]).then(([list, orders]) => {
      if (!alive) return;
      if (list.ok) setItems(list.data.items);
      if (orders.ok) setView(orders.data);
      const failed = !list.ok ? list : !orders.ok ? orders : null;
      if (failed) setLoadError(ipdErrorMessage(failed));
    });
    return () => {
      alive = false;
    };
  }, [admissionId]);

  const picked = chosen.flatMap((id) => items.filter((i) => i.id === id));
  const options: SearchOption[] = (['SCAN', 'LAB'] as const).flatMap((group) =>
    items
      .filter((i) => i.group === group && !chosen.includes(i.id))
      .map((i) => ({
        value: i.id,
        label:
          i.pricePaise === undefined
            ? i.name
            : fill(words.priced, { name: i.name, price: formatPaise(i.pricePaise) }),
        search: `${i.name} ${i.code}`,
        group: group === 'SCAN' ? words.groupScans : words.groupLab,
      })),
  );
  const warnings = picked.flatMap(warningsOf);

  function send(confirm: boolean) {
    const refusal = refusalOf(
      picked.length === 0 && ['items', words.needItem, words.needItem],
      !fields.doctorId && ['doctorId', words.needDoctor, staffCopy.ipd.fieldErrors.doctor],
      fields.needsNote && !fields.note.trim() && ['note', words.needNote, words.noteLine],
    );
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    setAskAnyway(false);
    void change.send(`admissions/${admissionId}/orders`, {
      items: chosen,
      doctorId: fields.doctorId,
      ...(fields.note.trim() ? { note: fields.note.trim() } : {}),
      emergency: fields.emergency,
      ...(confirm ? { confirm: true } : {}),
      idempotencyKey: key.current,
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send(false);
  }

  return (
    <Modal wide form title={words.order} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {loadError ? <Alert tone="danger">{loadError}</Alert> : null}
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <SearchSelect
          label={words.what}
          value=""
          options={options}
          placeholder={words.find}
          error={change.fields.errors.items}
          onChange={(value) => {
            change.fields.clear('items');
            setAskAnyway(false);
            if (value) setChosen((c) => [...c, value]);
          }}
        />
        {picked.length > 0 ? (
          <ul className="stack-tight" aria-label={words.chosen}>
            {picked.map((i) => (
              <li key={i.id} className="cluster">
                <span className="type-label">
                  {i.pricePaise === undefined
                    ? i.name
                    : fill(words.priced, { name: i.name, price: formatPaise(i.pricePaise) })}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={fill(words.remove, { name: i.name })}
                  onClick={() => setChosen((c) => c.filter((id) => id !== i.id))}
                >
                  ×
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        {warnings.length > 0 ? (
          <Alert tone="warning">
            {warnings.map((w) => (
              <span key={w} className="block">
                {w}
              </span>
            ))}
          </Alert>
        ) : null}
        <OrderFields
          state={fields}
          errors={change.fields.errors}
          clear={(f) => change.fields.clear(f)}
        />
        <p className="type-small text-muted-foreground">{words.charged}</p>
        <div className="settings-actions ipd-dialog-foot">
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {words.cancelWindow}
          </Button>
          {askAnyway ? (
            <Button
              type="button"
              className="touch-target"
              disabled={change.saving}
              onClick={() => send(true)}
            >
              {words.anyway}
            </Button>
          ) : (
            <Button type="submit" disabled={change.saving} className="touch-target">
              {change.saving ? words.saving : words.save}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}

/** Move one waiting outpatient test to this admission. */
function MoveDialog({
  admissionId,
  view,
  test,
  onClose,
  onDone,
}: {
  admissionId: string;
  view: OrdersView;
  test: { orderId: string; name: string };
  onClose: () => void;
  onDone: () => void;
}) {
  const words = copy();
  const [askAnyway, setAskAnyway] = useState(false);
  const fields = useOrderFields(view);
  const key = useRef(newIdempotencyKey());
  const change = useBedChange(onDone, (refused) => {
    if (refused.reason && CONFIRMABLE.has(refused.reason)) setAskAnyway(true);
    return ipdFieldErrors(refused, {
      doctorId: ['doctorId', staffCopy.ipd.fieldErrors.doctor],
      note: ['note', words.noteLine],
    });
  });
  const close = () => change.close(onClose);

  function send(confirm: boolean) {
    const refusal = refusalOf(
      !fields.doctorId && ['doctorId', words.needDoctor, staffCopy.ipd.fieldErrors.doctor],
      fields.needsNote && !fields.note.trim() && ['note', words.needNote, words.noteLine],
    );
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    setAskAnyway(false);
    void change.send(`admissions/${admissionId}/orders/move`, {
      orderId: test.orderId,
      doctorId: fields.doctorId,
      ...(fields.note.trim() ? { note: fields.note.trim() } : {}),
      emergency: fields.emergency,
      ...(confirm ? { confirm: true } : {}),
      idempotencyKey: key.current,
    });
  }

  return (
    <Modal form size="small" title={words.moveTitle} onClose={close}>
      <form
        ref={change.fields.box}
        className="section-stack"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          send(false);
        }}
      >
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">{fill(words.moveLine, { name: test.name })}</p>
        <OrderFields
          state={fields}
          errors={change.fields.errors}
          clear={(f) => change.fields.clear(f)}
        />
        <div className="settings-actions ipd-dialog-foot">
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {words.cancelWindow}
          </Button>
          {askAnyway ? (
            <Button type="button" disabled={change.saving} onClick={() => send(true)}>
              {words.anyway}
            </Button>
          ) : (
            <Button type="submit" disabled={change.saving} className="touch-target">
              {change.saving ? words.saving : words.moveConfirm}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}

/** Cancel the order, or (for who may only order) ask an Admin to. */
function CancelDialog({
  order,
  ask,
  onClose,
  onDone,
}: {
  order: IpdOrderRow;
  ask: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const words = copy();
  const [reason, setReason] = useState('');
  const lines = staffCopy.ipd.fieldErrors;
  const change = useBedChange(onDone, (refused) =>
    ipdFieldErrors(refused, { reason: ['reason', lines.reason] }),
  );
  const close = () => change.close(onClose);
  const key = useRef(newIdempotencyKey());
  return (
    <Modal form size="small" title={ask ? words.askTitle : words.cancelTitle} onClose={close}>
      <form
        ref={change.fields.box}
        className="section-stack"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const refusal = refusalOf(
            !reason.trim() && ['reason', staffCopy.ipd.money.needReason, lines.reason],
          );
          if (refusal) change.refuse(refusal);
          else if (ask) {
            void change.send(`orders/${order.id}/cancellation-requests`, {
              reason,
              idempotencyKey: key.current,
            });
          } else void change.send(`orders/${order.id}/cancellation`, { reason });
        }}
      >
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        <p className="type-label">
          {fill(ask ? words.askLine : words.cancelLine, { name: order.name })}
        </p>
        <InputField
          label={words.reason}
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
            {words.cancelWindow}
          </Button>
          <Button
            type="submit"
            variant={ask ? 'default' : 'destructive'}
            disabled={change.saving}
            className="touch-target"
          >
            {change.saving ? words.saving : ask ? words.askSubmit : words.cancelConfirm}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** The Orders tab of a patient file. */
export function OrdersSection({
  admissionId,
  version,
  onOrder,
  onChanged,
}: {
  admissionId: string;
  /** Goes up when something was ordered from outside the tab. */
  version: number;
  onOrder: () => void;
  onChanged: () => void;
}) {
  const words = copy();
  const [view, setView] = useState<OrdersView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [move, setMove] = useState<{ orderId: string; name: string } | null>(null);
  const [cancel, setCancel] = useState<{ order: IpdOrderRow; ask: boolean } | null>(null);
  const [done, setDone] = useState<IpdOrderRow | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await ipdGet<OrdersView>(`admissions/${admissionId}/orders`);
    if (result.ok) {
      setView(result.data);
      setError(null);
    } else {
      setError(ipdErrorMessage(result));
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load, version]);

  async function changed() {
    setMove(null);
    setCancel(null);
    setDone(null);
    await load();
    onChanged();
  }

  async function markDone(order: IpdOrderRow) {
    setBusy(true);
    const result = await ipdSend('POST', `orders/${order.id}/done`);
    setBusy(false);
    setDone(null);
    if (!result.ok) setError(ipdErrorMessage(result));
    else await changed();
  }

  if (!view) {
    return error ? <Alert tone="danger">{error}</Alert> : null;
  }
  const money = view.orders.some((o) => o.pricePaise !== undefined);
  return (
    <div className="section-stack ipd-orders">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <IpdCard
        title={words.title}
        actions={
          view.canRaise ? (
            <Button type="button" onClick={onOrder}>
              {words.order}
            </Button>
          ) : null
        }
      >
        {view.orders.length === 0 ? (
          <p className="type-label text-muted-foreground">{words.none}</p>
        ) : (
          <DataTable<IpdOrderRow>
            ariaLabel={words.title}
            stackOnPhone
            stacksBelow="medium"
            rows={view.orders}
            columns={[
              {
                id: 'name',
                header: words.colName,
                cell: (o) => (
                  <span className="ipd-order-actions">
                    <span className="type-label">{o.name}</span>
                    {o.emergency ? <Badge variant="danger">{words.emergencyTag}</Badge> : null}
                  </span>
                ),
              },
              { id: 'when', header: words.colWhen, cell: (o) => formatDateAndTime(o.orderedAt) },
              { id: 'who', header: words.colWho, cell: (o) => o.orderedBy },
              { id: 'doctor', header: words.colDoctor, cell: (o) => o.doctorName },
              {
                id: 'status',
                header: words.colStatus,
                cell: (o) => (
                  <span className="ipd-order-status">
                    <Badge variant={STATUS_TONE[o.status] ?? 'neutral'}>
                      {words.status[o.status] ?? o.status}
                    </Badge>
                    {o.hasReport && !o.reportOpened ? (
                      <Badge variant="info">{words.newReport}</Badge>
                    ) : null}
                    {o.cancelRequest?.status === 'REQUESTED' ? (
                      <span className="type-small text-muted-foreground">
                        {fill(words.askedBy, {
                          name: o.cancelRequest.by,
                          reason: o.cancelRequest.reason,
                        })}
                      </span>
                    ) : null}
                    {o.cancelRequest?.status === 'DECLINED' && o.status !== 'CANCELLED' ? (
                      <span className="type-small text-muted-foreground">
                        {fill(words.askDeclined, {
                          name: o.cancelRequest.decidedBy ?? '',
                          note: o.cancelRequest.note ?? '',
                        })}
                      </span>
                    ) : null}
                    {o.cancelled ? (
                      <span className="type-small text-muted-foreground">
                        {fill(words.cancelledBy, {
                          name: o.cancelled.by,
                          reason: o.cancelled.reason,
                        })}
                      </span>
                    ) : null}
                  </span>
                ),
              },
              ...(money
                ? [
                    {
                      id: 'amount',
                      header: words.colAmount,
                      align: 'end' as const,
                      cell: (o: IpdOrderRow) =>
                        o.pricePaise === undefined ? '' : formatPaise(o.pricePaise),
                    },
                  ]
                : []),
              {
                id: 'actions',
                header: words.colActions,
                cell: (o) => (
                  <span className="ipd-order-actions">
                    {o.hasReport ? (
                      <a
                        className={buttonVariants({ variant: 'outline', size: 'sm' })}
                        href={`${IPD_ROUTE_BASE}/admissions/${admissionId}/orders/${o.id}/report`}
                        target="_blank"
                        rel="noopener noreferrer"
                        // the opening is recorded: read the list again so the mark clears
                        onClick={() => window.setTimeout(() => void load(), 2000)}
                      >
                        {words.openReport}
                      </a>
                    ) : null}
                    {o.canMarkDone ? (
                      <Button type="button" size="sm" variant="outline" onClick={() => setDone(o)}>
                        {words.markDone}
                      </Button>
                    ) : null}
                    {o.canCancel ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setCancel({ order: o, ask: false })}
                      >
                        {words.cancel}
                      </Button>
                    ) : null}
                    {o.canAskCancel ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setCancel({ order: o, ask: true })}
                      >
                        {words.ask}
                      </Button>
                    ) : null}
                    {o.doneScanNoCancel ? (
                      <span className="type-small text-muted-foreground">{words.doneScan}</span>
                    ) : null}
                  </span>
                ),
              },
            ]}
          />
        )}
      </IpdCard>
      {view.canRaise && view.waitingOpd && view.waitingOpd.length > 0 ? (
        <IpdCard title={words.waitingTitle} hint={words.waitingHint}>
          <ul className="stack-tight">
            {view.waitingOpd.map((w) => (
              <li key={w.orderId} className="cluster">
                <span className="type-label">{w.name}</span>
                <span className="type-small text-muted-foreground">
                  {formatDateAndTime(w.orderedAt)}
                </span>
                <Button type="button" size="sm" variant="outline" onClick={() => setMove(w)}>
                  {words.move}
                </Button>
              </li>
            ))}
          </ul>
        </IpdCard>
      ) : null}
      {move ? (
        <MoveDialog
          admissionId={admissionId}
          view={view}
          test={move}
          onClose={() => setMove(null)}
          onDone={() => void changed()}
        />
      ) : null}
      {cancel ? (
        <CancelDialog
          order={cancel.order}
          ask={cancel.ask}
          onClose={() => setCancel(null)}
          onDone={() => void changed()}
        />
      ) : null}
      {done ? (
        <ConfirmDialog
          title={words.doneTitle}
          confirmLabel={words.doneConfirm}
          busy={busy}
          onConfirm={() => void markDone(done)}
          onCancel={() => setDone(null)}
        >
          {fill(words.doneLine, { name: done.name })}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
