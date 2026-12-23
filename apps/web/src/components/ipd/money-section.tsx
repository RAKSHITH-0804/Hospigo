'use client';

import { useEffect, useRef, useState } from 'react';
import { AddChargeDialog, DiscountDialog, ReverseDialog } from '@/components/ipd/money-dialogs';
import { IpdCard, KeyValues } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDate, formatDateAndTime } from '@/lib/format-datetime';
import { ipdGet, ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { AccountCharge, AccountView, Undone } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';

const DAILY = ['ROOM_RENT', 'NURSING', 'DUTY_DOCTOR'] as const;

type Day = { date: string; room: string; amounts: Record<string, number>; total: number };

/** The standing daily charges, one row for each day. */
function daysOf(charges: AccountCharge[]): Day[] {
  const days = new Map<string, Day>();
  for (const c of charges) {
    if (c.source !== 'DAILY' || c.reversed) continue;
    const day = days.get(c.date) ?? { date: c.date, room: '', amounts: {}, total: 0 };
    day.amounts[c.kind] = c.amountPaise;
    day.total += c.amountPaise;
    if (c.kind === 'ROOM_RENT') day.room = c.description;
    days.set(c.date, day);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const reversedText = (undone: Undone) =>
  fill(undone.bySystem ? staffCopy.ipd.money.reversedBySystem : staffCopy.ipd.money.reversedBy, {
    name: undone.by,
    time: formatDateAndTime(undone.at),
    reason: undone.reason ?? '',
  });

/** The account of one admission in the browser, read again when the patient file changes. */
export function useAccount({
  admissionId,
  initial,
  initialErrorCode,
  changed,
}: {
  admissionId: string;
  initial: AccountView | null;
  initialErrorCode: string | null;
  /** Changes when the patient file was read again: a move or a correction changes the days. */
  changed: unknown;
}) {
  const [account, setAccount] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const seen = useRef(changed);

  async function reload() {
    const result = await ipdGet<AccountView>(`admissions/${admissionId}/account`);
    if (result.ok) {
      setAccount(result.data);
      setError(null);
    } else {
      setError(ipdErrorMessage(result));
    }
  }

  useEffect(() => {
    if (seen.current === changed) return;
    seen.current = changed;
    void reload();
  });

  return { account, error, setError, reload };
}

export type AccountState = ReturnType<typeof useAccount>;

/** Room and fees (posted and not yet added), other charges, and the number of days charged. */
export function summaryOf(account: AccountView) {
  const other = account.charges
    .filter((c) => c.source !== 'DAILY' && !c.reversed)
    .reduce((total, c) => total + c.amountPaise, 0);
  const days = new Set([
    ...daysOf(account.charges).map((d) => d.date),
    ...account.pending.filter((p) => p.amountPaise > 0).map((p) => p.date),
  ]);
  return { other, roomFees: account.chargesPaise - other, days: days.size };
}

export type BedRow = { id: string; bed: string; category: string; from: string; to: string | null };

/** The beds of the stay, as both tabs list them. */
export function BedHistory({ title, rows }: { title: string; rows: BedRow[] }) {
  const copy = staffCopy.ipd.file;
  if (rows.length === 0) return null;
  return (
    <IpdCard title={title}>
      <DataTable
        ariaLabel={title}
        stackOnPhone
        rows={rows}
        columns={[
          {
            id: 'bed',
            header: copy.bed,
            cell: (h) => (
              <>
                {h.bed}
                <span className="type-small text-muted-foreground"> {h.category}</span>
              </>
            ),
          },
          { id: 'from', header: copy.from, cell: (h) => formatDateAndTime(h.from) },
          { id: 'to', header: copy.to, cell: (h) => (h.to ? formatDateAndTime(h.to) : copy.now) },
        ]}
      />
    </IpdCard>
  );
}

type ChargesProps = {
  admissionId: string;
  state: AccountState;
  /** ipd.charges.write */
  canWrite: boolean;
  /** ipd.discounts.approve */
  canApprove: boolean;
  beds?: BedRow[];
};

/** The Charges tab: daily and other charges, the log, and the bill so far beside them. */
export function MoneyCharges({
  admissionId,
  state,
  canWrite,
  canApprove,
  beds = [],
}: ChargesProps) {
  const copy = staffCopy.ipd.money;
  const { account, error, setError } = state;
  const [dialog, setDialog] = useState<
    'charge' | 'discount' | { path: string; title: string } | null
  >(null);
  const [adding, setAdding] = useState(false);
  const busy = useRef(false);

  async function reload() {
    setDialog(null);
    await state.reload();
  }

  async function addDays() {
    if (busy.current) return;
    busy.current = true;
    setAdding(true);
    const result = await ipdSend('POST', `admissions/${admissionId}/account/refresh`);
    busy.current = false;
    setAdding(false);
    if (result.ok) await reload();
    else setError(ipdErrorMessage(result));
  }

  if (!account) {
    return (
      <IpdCard title={copy.title}>
        <Alert tone="danger">{error ?? copy.loadError}</Alert>
      </IpdCard>
    );
  }

  const days = daysOf(account.charges);
  const others = account.charges.filter((c) => c.source !== 'DAILY');
  const totals = summaryOf(account);
  const what = (c: AccountCharge) =>
    c.source === 'DAILY'
      ? [copy.kinds[c.kind], c.description].filter(Boolean).join(': ')
      : c.description;

  return (
    <div className="section-stack">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {account.discountAboveCharges ? <Alert tone="warning">{copy.discountAbove}</Alert> : null}
      <div className="list-with-panel">
        <div className="ipd-side">
          <IpdCard title={copy.daily} hint={copy.dailyHint}>
            {days.length === 0 ? (
              <p className="type-label">{copy.noDaily}</p>
            ) : (
              <>
                <DataTable
                  ariaLabel={copy.daily}
                  stackOnPhone
                  rows={days.map((d) => ({ ...d, id: d.date }))}
                  columns={[
                    {
                      id: 'date',
                      header: copy.date,
                      cell: (d) => formatDate(d.date),
                      nowrap: true,
                    },
                    { id: 'room', header: copy.room, cell: (d) => d.room },
                    ...DAILY.map((kind) => ({
                      id: kind,
                      header: copy.kinds[kind]!,
                      align: 'end' as const,
                      cell: (d: Day) => (d.amounts[kind] ? formatPaise(d.amounts[kind]) : ''),
                    })),
                    {
                      id: 'total',
                      header: copy.dayTotal,
                      align: 'end',
                      cell: (d) => formatPaise(d.total),
                    },
                  ]}
                />
                <div className="cluster-between">
                  <strong className="type-label-strong">
                    {fill(copy.roomFeesDays, { n: String(days.length) })}
                  </strong>
                  <strong className="type-label-strong">
                    {formatPaise(days.reduce((total, d) => total + d.total, 0))}
                  </strong>
                </div>
              </>
            )}
          </IpdCard>

          <IpdCard title={copy.other}>
            {others.length === 0 ? (
              <p className="type-label">{copy.noOther}</p>
            ) : (
              <DataTable
                ariaLabel={copy.other}
                stackOnPhone
                rows={others}
                columns={[
                  { id: 'date', header: copy.date, cell: (c) => formatDate(c.date), nowrap: true },
                  { id: 'what', header: copy.description, cell: (c) => c.description },
                  {
                    id: 'count',
                    header: copy.quantity,
                    cell: (c) => `${c.quantity} × ${formatPaise(c.unitPricePaise)}`,
                  },
                  {
                    id: 'amount',
                    header: copy.amount,
                    align: 'end',
                    cell: (c) => formatPaise(c.amountPaise),
                  },
                  {
                    id: 'state',
                    header: copy.state,
                    cell: (c) =>
                      c.reversed ? (
                        reversedText(c.reversed)
                      ) : canApprove && account.open ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setDialog({
                              path: `charges/${c.id}/reverse`,
                              title: fill(copy.reverseTitle, { what: c.description }),
                            })
                          }
                        >
                          {copy.reverse}
                        </Button>
                      ) : null,
                  },
                ]}
              />
            )}
          </IpdCard>

          {account.charges.length > 0 ? (
            <IpdCard title={copy.log}>
              <DataTable
                ariaLabel={copy.log}
                stackOnPhone
                rows={[...account.charges].reverse()}
                columns={[
                  { id: 'day', header: copy.logDay, cell: (c) => formatDate(c.date), nowrap: true },
                  { id: 'what', header: copy.description, cell: what },
                  {
                    id: 'amount',
                    header: copy.amount,
                    align: 'end',
                    cell: (c) => formatPaise(c.amountPaise),
                  },
                  {
                    id: 'state',
                    header: copy.logState,
                    cell: (c) => (c.reversed ? reversedText(c.reversed) : copy.added),
                  },
                ]}
              />
            </IpdCard>
          ) : null}

          <BedHistory title={copy.roomHistory} rows={beds} />
        </div>

        <div className="ipd-side">
          <IpdCard title={copy.billSoFar} hint={copy.noInterim}>
            <KeyValues
              rows={[
                [copy.roomFees, formatPaise(totals.roomFees)],
                [copy.other, formatPaise(totals.other)],
                [
                  copy.pending,
                  account.pendingPaise !== 0 ? formatPaise(account.pendingPaise) : null,
                ],
                [copy.discounts, formatPaise(account.discountPaise)],
                [copy.balance, formatPaise(account.balancePaise)],
              ]}
            />
            {account.open && canWrite ? (
              <div className="stack-tight">
                {account.pending.length > 0 ? (
                  <Button type="button" disabled={adding} onClick={() => void addDays()}>
                    {adding ? staffCopy.ipd.admit.saving : copy.addDays}
                  </Button>
                ) : null}
                <Button type="button" variant="outline" onClick={() => setDialog('charge')}>
                  {copy.addCharge}
                </Button>
              </div>
            ) : null}
          </IpdCard>

          {canApprove || account.discounts.length > 0 ? (
            <IpdCard title={copy.discountTitle} hint={copy.discountHint}>
              {account.discounts.length === 0 ? (
                <p className="type-small text-muted-foreground">{copy.noDiscount}</p>
              ) : (
                <ul className="row-list">
                  {account.discounts.map((d) => (
                    <li key={d.id} className="stack-tight">
                      <strong className="type-label-strong">{formatPaise(d.amountPaise)}</strong>
                      <span className="type-small">{d.reason}</span>
                      <span className="type-small text-muted-foreground">
                        {d.by} · {formatDateAndTime(d.at)}
                      </span>
                      {d.reversed ? (
                        <span className="type-small">{reversedText(d.reversed)}</span>
                      ) : canApprove && account.open ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setDialog({
                              path: `discounts/${d.id}/reverse`,
                              title: fill(copy.reverseTitle, { what: formatPaise(d.amountPaise) }),
                            })
                          }
                        >
                          {copy.reverse}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {account.open && canApprove ? (
                <Button type="button" variant="outline" onClick={() => setDialog('discount')}>
                  {copy.giveDiscount}
                </Button>
              ) : null}
            </IpdCard>
          ) : null}
        </div>
      </div>

      {dialog === 'charge' ? (
        <AddChargeDialog
          admissionId={admissionId}
          account={account}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'discount' ? (
        <DiscountDialog
          admissionId={admissionId}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog && typeof dialog === 'object' ? (
        <ReverseDialog
          target={dialog}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
    </div>
  );
}

/** The Charges tab with its own account (the patient file shares one account between its tabs). */
export function MoneySection({
  initial,
  initialErrorCode,
  changed,
  ...props
}: Omit<ChargesProps, 'state'> & {
  initial: AccountView | null;
  initialErrorCode: string | null;
  changed: unknown;
}) {
  const state = useAccount({
    admissionId: props.admissionId,
    initial,
    initialErrorCode,
    changed,
  });
  return <MoneyCharges {...props} state={state} />;
}
