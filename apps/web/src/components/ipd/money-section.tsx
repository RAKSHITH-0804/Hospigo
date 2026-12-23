'use client';

import { useEffect, useRef, useState } from 'react';
import { AddChargeDialog, DiscountDialog, ReverseDialog } from '@/components/ipd/money-dialogs';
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

/** Charges, discounts and the balance of one admission. Deposits and the bill come later. */
export function MoneySection({
  admissionId,
  initial,
  initialErrorCode,
  canWrite,
  canApprove,
  changed,
}: {
  admissionId: string;
  initial: AccountView | null;
  initialErrorCode: string | null;
  /** ipd.charges.write */
  canWrite: boolean;
  /** ipd.discounts.approve */
  canApprove: boolean;
  /** Changes when the patient file was read again: a move or a correction changes the days. */
  changed: unknown;
}) {
  const copy = staffCopy.ipd.money;
  const [account, setAccount] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [dialog, setDialog] = useState<
    'charge' | 'discount' | { path: string; title: string } | null
  >(null);
  const [adding, setAdding] = useState(false);
  const busy = useRef(false);
  const seen = useRef(changed);

  async function reload() {
    setDialog(null);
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
      <section className="form-card section-stack" aria-label={copy.title}>
        <h2 className="type-label-strong">{copy.title}</h2>
        <Alert tone="danger">{error ?? copy.loadError}</Alert>
      </section>
    );
  }

  const days = daysOf(account.charges);
  const others = account.charges.filter((c) => c.source !== 'DAILY');
  const money = (label: string, paise: number) => (
    <div>
      <dt className="type-small text-muted-foreground">{label}</dt>
      <dd className="type-label-strong">{formatPaise(paise)}</dd>
    </div>
  );

  return (
    <section className="form-card section-stack" aria-label={copy.title}>
      <h2 className="type-label-strong">{copy.title}</h2>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {account.discountAboveCharges ? <Alert tone="warning">{copy.discountAbove}</Alert> : null}
      <dl className="ipd-facts">
        {money(copy.charges, account.postedPaise)}
        {account.pendingPaise !== 0 ? money(copy.pending, account.pendingPaise) : null}
        {money(copy.discounts, account.discountPaise)}
        {money(copy.balance, account.balancePaise)}
      </dl>
      {account.open ? (
        <div className="cluster">
          {canWrite && account.pending.length > 0 ? (
            <Button type="button" disabled={adding} onClick={() => void addDays()}>
              {adding ? staffCopy.ipd.admit.saving : copy.addDays}
            </Button>
          ) : null}
          {canWrite ? (
            <Button type="button" variant="outline" onClick={() => setDialog('charge')}>
              {copy.addCharge}
            </Button>
          ) : null}
          {canApprove ? (
            <Button type="button" variant="outline" onClick={() => setDialog('discount')}>
              {copy.giveDiscount}
            </Button>
          ) : null}
        </div>
      ) : null}
      <p className="type-small text-muted-foreground">{copy.todayNote}</p>

      {days.length > 0 ? (
        <>
          <h3 className="type-label-strong">{copy.daily}</h3>
          <DataTable
            ariaLabel={copy.daily}
            stackOnPhone
            rows={days.map((d) => ({ ...d, id: d.date }))}
            columns={[
              { id: 'date', header: copy.date, cell: (d) => formatDate(d.date), nowrap: true },
              { id: 'room', header: copy.room, cell: (d) => d.room },
              ...DAILY.map((kind) => ({
                id: kind,
                header: copy.kinds[kind]!,
                cell: (d: Day) => (d.amounts[kind] ? formatPaise(d.amounts[kind]) : ''),
              })),
              { id: 'total', header: copy.dayTotal, cell: (d) => formatPaise(d.total) },
            ]}
          />
        </>
      ) : null}

      {others.length > 0 ? (
        <>
          <h3 className="type-label-strong">{copy.other}</h3>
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
              { id: 'amount', header: copy.amount, cell: (c) => formatPaise(c.amountPaise) },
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
        </>
      ) : null}

      {account.discounts.length > 0 ? (
        <>
          <h3 className="type-label-strong">{copy.discounts}</h3>
          <DataTable
            ariaLabel={copy.discounts}
            stackOnPhone
            rows={account.discounts}
            columns={[
              { id: 'at', header: copy.date, cell: (d) => formatDateAndTime(d.at) },
              { id: 'by', header: copy.by, cell: (d) => d.by },
              { id: 'why', header: copy.reason, cell: (d) => d.reason },
              { id: 'amount', header: copy.amount, cell: (d) => formatPaise(d.amountPaise) },
              {
                id: 'state',
                header: copy.state,
                cell: (d) =>
                  d.reversed ? (
                    reversedText(d.reversed)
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
                  ) : null,
              },
            ]}
          />
        </>
      ) : null}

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
    </section>
  );
}
