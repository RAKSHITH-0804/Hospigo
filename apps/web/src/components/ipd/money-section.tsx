'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AddChargeDialog,
  DepositDialog,
  DiscountDialog,
  RefundNowDialog,
  RefundRequestDialog,
  ReverseDialog,
} from '@/components/ipd/money-dialogs';
import { Badge } from '@/components/ui/badge';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { IpdCard, KeyValues } from '@/components/ipd/ipd-ui';
import { RefundActions } from '@/components/ipd/refund-actions';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { dayInZone, formatDate, formatDateAndTime, hospitalTimeZone } from '@/lib/format-datetime';
import { ipdGet, ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { AccountCharge, AccountView, Deposit, RefundRequest, Undone } from '@/lib/ipd/types';
import { printPaths } from '@/lib/print/direct-print';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';

const DAILY = ['ROOM_RENT', 'NURSING', 'DUTY_DOCTOR'] as const;

type Day = {
  date: string;
  room: string;
  amounts: Record<string, number>;
  /** Consultant visits of the day: how many at each fee. */
  visits: Record<number, number>;
  total: number;
};

/** Room and fees: the daily charges and the signed consultant visits. */
const isRoomOrFee = (c: AccountCharge) => c.source === 'DAILY' || c.kind === 'CONSULTANT_VISIT';

/** The standing room and fee charges, one row for each day. */
function daysOf(charges: AccountCharge[]): Day[] {
  const days = new Map<string, Day>();
  for (const c of charges) {
    if (!isRoomOrFee(c) || c.reversed) continue;
    const day = days.get(c.date) ?? {
      date: c.date,
      room: '',
      amounts: {},
      visits: {},
      total: 0,
    };
    day.amounts[c.kind] = (day.amounts[c.kind] ?? 0) + c.amountPaise;
    if (c.kind === 'CONSULTANT_VISIT') {
      day.visits[c.unitPricePaise] = (day.visits[c.unitPricePaise] ?? 0) + c.quantity;
    }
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
    .filter((c) => !isRoomOrFee(c) && !c.reversed)
    .reduce((total, c) => total + c.amountPaise, 0);
  const days = new Set([
    // a day is billed by its daily charges; a visit alone does not make one
    ...daysOf(account.charges.filter((c) => c.source === 'DAILY')).map((d) => d.date),
    ...account.pending.filter((p) => p.amountPaise > 0).map((p) => p.date),
  ]);
  return { other, roomFees: account.chargesPaise - other, days: days.size };
}

/** One line of the posting log: a charge, or money received. */
type LogRow = { id: string; date: string; what: string; amountPaise: number; state: string };

/** The deposits of the account, newest first, each with its receipt. */
/** "Room rent: General", "Consultant visit: the doctor"; a hand-entered charge is its own words. */
export function chargeLabel(c: AccountCharge): string {
  return c.source === 'MANUAL'
    ? c.description
    : [staffCopy.ipd.money.kinds[c.kind], c.description].filter(Boolean).join(': ');
}

function DepositList({ deposits, canCollect }: { deposits: Deposit[]; canCollect: boolean }) {
  const copy = staffCopy.ipd.money;
  if (deposits.length === 0)
    return <p className="type-small text-muted-foreground">{copy.noDeposit}</p>;
  return (
    <ul className="row-list ipd-entries">
      {[...deposits].reverse().map((d) => (
        <li key={d.id} className="stack-tight">
          <span className="cluster-between">
            <span className="type-small">
              {[d.mode, d.referenceNo].filter(Boolean).join(' · ')}
            </span>
            <strong className="type-label-strong">{formatPaise(d.amountPaise)}</strong>
          </span>
          <span className="type-small text-muted-foreground">
            {[
              formatDateAndTime(d.at),
              fill(copy.receiptLine, { number: d.receiptNumber }),
              d.by,
            ].join(' · ')}
          </span>
          {canCollect ? (
            <DirectPrintButton
              path={printPaths.depositReceipt(d.id)}
              label={copy.printReceipt}
              variant="outline"
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

const REFUND_TONE = { REQUESTED: 'warning', APPROVED: 'success', REJECTED: 'danger' } as const;

/** Every refund asked for on this admission, newest first, with where it stands. */
function RefundList({ requests }: { requests: RefundRequest[] }) {
  const copy = staffCopy.ipd.money;
  if (requests.length === 0) return null;
  const status = {
    REQUESTED: copy.refundWaiting,
    APPROVED: copy.refundApproved,
    REJECTED: copy.refundDeclined,
  };
  return (
    <>
      <h3 className="type-label-strong">{copy.refunds}</h3>
      <ul className="row-list ipd-entries">
        {requests.map((r) => (
          <li key={r.id} className="stack-tight">
            <span className="cluster-between">
              <span className="flex flex-wrap gap-[var(--space-2)]">
                <Badge variant={REFUND_TONE[r.status]}>{status[r.status]}</Badge>
                {r.direct ? <Badge variant="warning">{copy.onePerson}</Badge> : null}
              </span>
              <strong className="type-label-strong">{formatPaise(r.amountPaise)}</strong>
            </span>
            <span className="type-small">
              {[r.reason, r.status === 'REJECTED' ? r.decisionNote : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span className="type-small text-muted-foreground">
              {[
                r.by,
                formatDateAndTime(r.at),
                r.direct ? null : r.decidedBy,
                r.refundNumber ? fill(copy.voucher, { number: r.refundNumber }) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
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
  /** ipd.deposits.collect */
  canCollect?: boolean;
  /** ipd.refunds.request */
  canRefund?: boolean;
  beds?: BedRow[];
};

/** The Charges tab: daily and other charges, the log, and the bill so far beside them. */
export function MoneyCharges({
  admissionId,
  state,
  canWrite,
  canApprove,
  canCollect = false,
  canRefund = false,
  beds = [],
}: ChargesProps) {
  const copy = staffCopy.ipd.money;
  const { account, error, setError } = state;
  const [dialog, setDialog] = useState<
    | 'charge'
    | 'discount'
    | 'deposit'
    | 'refund'
    | 'refundNow'
    | { path: string; title: string }
    | null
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
  const others = account.charges.filter((c) => !isRoomOrFee(c));
  const withVisits = days.some((d) => Object.keys(d.visits).length > 0);
  const totals = summaryOf(account);
  const log: LogRow[] = [
    ...[...account.charges].reverse().map((c) => ({
      id: c.id,
      date: c.date,
      what: chargeLabel(c),
      amountPaise: c.amountPaise,
      state: c.reversed ? reversedText(c.reversed) : copy.added,
    })),
    ...account.deposits.map((d) => ({
      id: d.id,
      date: dayInZone(new Date(d.at), hospitalTimeZone()),
      what: fill(copy.depositIn, { mode: d.mode }),
      amountPaise: d.amountPaise,
      state: fill(copy.logReceivedBy, { name: d.by }),
    })),
    ...account.refunds.map((r) => ({
      id: r.id,
      date: dayInZone(new Date(r.at), hospitalTimeZone()),
      what: fill(copy.refundIn, { mode: r.mode }),
      amountPaise: r.amountPaise,
      state: fill(copy.logRefundedBy, { name: r.by }),
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const held = account.depositHeldPaise;

  return (
    <div className="section-stack">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {account.discountAboveCharges ? <Alert tone="warning">{copy.discountAbove}</Alert> : null}
      {account.insured === undefined ? null : (
        <p className="type-small text-muted-foreground">
          {fill(staffCopy.ipd.billingChange.now, {
            type: account.insured ? staffCopy.ipd.admit.insurance : staffCopy.ipd.admit.selfPay,
          })}
        </p>
      )}
      {account.billAlert ? (
        <Alert tone="warning">
          {fill(copy.alertReached, { amount: formatPaise(account.billAlertPaise) })}
        </Alert>
      ) : null}
      <div className="ipd-with-column">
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
                      labelOnPhone: true,
                      align: 'end' as const,
                      cell: (d: Day) => (d.amounts[kind] ? formatPaise(d.amounts[kind]) : ''),
                    })),
                    ...(withVisits
                      ? [
                          {
                            id: 'visits',
                            header: copy.consultantVisits,
                            labelOnPhone: true,
                            align: 'end' as const,
                            cell: (d: Day) =>
                              Object.entries(d.visits)
                                .map(([fee, count]) => `${count} × ${formatPaise(Number(fee))}`)
                                .join(' + '),
                          },
                        ]
                      : []),
                    {
                      id: 'total',
                      header: copy.dayTotal,
                      labelOnPhone: true,
                      align: 'end',
                      cell: (d) => formatPaise(d.total),
                    },
                  ]}
                />
                <div className="cluster-between">
                  <strong className="type-label-strong">{copy.roomFees}</strong>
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
                // five short columns: still a table in the main column of a laptop
                stacksBelow="snug"
                rows={others}
                columns={[
                  { id: 'date', header: copy.date, cell: (c) => formatDate(c.date), nowrap: true },
                  { id: 'what', header: copy.description, cell: chargeLabel },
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
                      ) : c.source === 'MANUAL' && canApprove && account.open ? (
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

          {account.unsigned.length > 0 ? (
            <IpdCard title={copy.unsignedTitle} hint={copy.unsignedHint}>
              <ul className="row-list">
                {account.unsigned.map((u) => {
                  const name =
                    u.kind === 'VISIT'
                      ? copy.kinds.CONSULTANT_VISIT!
                      : [copy.kinds.PROCEDURE, u.itemName].filter(Boolean).join(': ');
                  const counted = u.quantity > 1 ? `${name} × ${u.quantity}` : name;
                  return (
                    <li key={u.id} className="cluster-between">
                      <span className="type-small">
                        {[
                          formatDate(u.date),
                          u.reversal ? fill(copy.reversalOf, { what: counted }) : counted,
                          u.doctorName,
                          u.cannotSign ? staffCopy.ipd.visiting.cannotSign : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </IpdCard>
          ) : null}

          {log.length > 0 ? (
            <IpdCard title={copy.log}>
              <DataTable<LogRow>
                ariaLabel={copy.log}
                stackOnPhone
                rows={log}
                columns={[
                  { id: 'day', header: copy.logDay, cell: (c) => formatDate(c.date), nowrap: true },
                  { id: 'what', header: copy.description, cell: (c) => c.what },
                  {
                    id: 'amount',
                    header: copy.amount,
                    align: 'end',
                    cell: (c) => formatPaise(c.amountPaise),
                  },
                  { id: 'state', header: copy.logState, cell: (c) => c.state },
                ]}
              />
            </IpdCard>
          ) : null}

          <BedHistory title={copy.roomHistory} rows={beds} />
        </div>

        <div className="ipd-side">
          <IpdCard
            title={copy.billSoFar}
            hint={
              account.billAlertPaise > 0
                ? `${copy.noInterim} ${fill(copy.alertAt, { amount: formatPaise(account.billAlertPaise) })}.`
                : copy.noInterim
            }
          >
            <KeyValues
              rows={[
                [copy.roomFees, formatPaise(account.postedPaise - totals.other)],
                [copy.other, formatPaise(totals.other)],
                [
                  copy.pending,
                  account.pendingPaise !== 0 ? formatPaise(account.pendingPaise) : null,
                ],
                [copy.discounts, formatPaise(account.discountPaise)],
                [copy.balance, formatPaise(account.balancePaise)],
                [copy.depositHeld, held !== 0 ? formatPaise(held) : null],
                [
                  account.toPayPaise < 0 ? copy.leftOver : copy.toPay,
                  held !== 0 ? formatPaise(Math.abs(account.toPayPaise)) : null,
                ],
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

          {account.deposits.length > 0 || (account.open && canCollect) ? (
            <IpdCard title={copy.depositHistory} hint={copy.depositNote}>
              <DepositList deposits={account.deposits} canCollect={canCollect} />
              <RefundList requests={account.refundRequests} />
              {/* this tab already needs ipd.charges.read; the statement needs the deposit right too */}
              {canCollect ? (
                <DirectPrintButton
                  path={printPaths.moneyStatement(admissionId)}
                  label={staffCopy.ipd.statement.print}
                />
              ) : null}
              {account.open && canCollect ? (
                <Button type="button" onClick={() => setDialog('deposit')}>
                  {copy.takeDeposit}
                </Button>
              ) : null}
              {/* money can go back after a discharge too, so this does not ask whether it is open */}
              <RefundActions
                account={account}
                canAskRefund={canRefund}
                onNow={() => setDialog('refundNow')}
                onAsk={() => setDialog('refund')}
              />
            </IpdCard>
          ) : null}

          {canApprove || account.discounts.length > 0 ? (
            <IpdCard title={copy.discountTitle} hint={copy.discountHint}>
              {account.discounts.length === 0 ? (
                <p className="type-small text-muted-foreground">{copy.noDiscount}</p>
              ) : (
                <ul className="row-list ipd-entries">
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
      {dialog === 'refund' ? (
        <RefundRequestDialog
          admissionId={admissionId}
          refundablePaise={account.refundablePaise}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'refundNow' && account.refundAlone ? (
        <RefundNowDialog
          admissionId={admissionId}
          maxPaise={account.refundAlone.maxPaise}
          waitingPaise={account.refundAlone.waitingPaise}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'deposit' ? (
        <DepositDialog
          admissionId={admissionId}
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
