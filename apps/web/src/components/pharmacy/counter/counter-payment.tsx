'use client';

import { CreditCard, Smartphone, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { inputOfPaise, paiseOfInput } from '@/lib/pharmacy/billing-format';
import { paidOf } from '@/lib/pharmacy/counter-basket';
import type { PaymentEntry, PaymentMode } from '@/lib/pharmacy/counter-types';

const copy = staffCopy.pharmacy.billing.counter.pay;
const ORDER = ['CASH', 'UPI', 'CARD'];
const rankOf = (code: string) => {
  const at = ORDER.indexOf(code);
  return at === -1 ? ORDER.length : at;
};
const ICONS: Record<string, typeof Wallet> = { CASH: Wallet, UPI: Smartphone, CARD: CreditCard };

/** Payment by mode (split allowed), the rest on credit, and the change to give for cash. The API checks every amount. */
export function CounterPayment({
  modes,
  entries,
  totalPaise,
  onChange,
}: {
  modes: PaymentMode[];
  entries: PaymentEntry[];
  totalPaise: number;
  onChange: (entries: PaymentEntry[]) => void;
}) {
  const [received, setReceived] = useState('');
  const paid = paidOf(entries);
  const bad = paid === null;
  const over = paid !== null && paid > totalPaise;
  const left = paid === null ? 0 : Math.max(totalPaise - paid, 0);

  const entryOf = (modeId: string): PaymentEntry =>
    entries.find((e) => e.paymentModeId === modeId) ?? {
      paymentModeId: modeId,
      amountText: '',
      referenceNo: '',
    };
  const set = (modeId: string, p: Partial<PaymentEntry>) => {
    const cur = entryOf(modeId);
    const next = { ...cur, ...p };
    onChange(
      entries.some((e) => e.paymentModeId === modeId)
        ? entries.map((e) => (e.paymentModeId === modeId ? next : e))
        : [...entries, next],
    );
  };
  /** Puts the whole amount that is still unpaid into one mode. */
  const fill = (modeId: string) => {
    const others = entries
      .filter((e) => e.paymentModeId !== modeId)
      .reduce((n, e) => n + (paiseOfInput(e.amountText) ?? 0), 0);
    set(modeId, { amountText: inputOfPaise(Math.max(totalPaise - others, 0)) });
  };

  if (modes.length === 0) {
    return (
      <section className="pb-panel" aria-labelledby="pb-pay-title">
        <h2 id="pb-pay-title" className="type-section-title">
          {copy.title}
        </h2>
        <p className="type-small text-muted-foreground">{copy.noModes}</p>
      </section>
    );
  }

  const cash = modes.find((m) => m.code === 'CASH');
  const cashPaise = cash ? paiseOfInput(entryOf(cash.id).amountText) : null;
  const receivedPaise = received.trim() === '' ? null : paiseOfInput(received);
  const change =
    cash && cashPaise !== null && receivedPaise !== null && receivedPaise > cashPaise
      ? receivedPaise - cashPaise
      : null;

  const showCash = cash !== undefined && cashPaise !== null && cashPaise > 0;
  const onCredit = left > 0;

  return (
    <section className="pb-panel" aria-labelledby="pb-pay-title">
      <h2 id="pb-pay-title" className="type-section-title">
        {copy.title}
      </h2>
      <div className="pb-pay-rows">
        {[...modes]
          .sort((a, b) => rankOf(a.code) - rankOf(b.code))
          .map((m) => {
            const e = entryOf(m.id);
            const amountBad = e.amountText.trim() !== '' && paiseOfInput(e.amountText) === null;
            const hasAmount = e.amountText.trim() !== '' && !amountBad;
            const Icon = ICONS[m.code] ?? Wallet;
            return (
              <div key={m.id} className="pb-pay-row">
                <div className="pb-pay-amount">
                  <span className="pb-pay-label">
                    <Icon aria-hidden="true" />
                    {m.name}
                  </span>
                  <InputField
                    label={copy.mode.replace('{mode}', m.name)}
                    hideLabel
                    aria-label={copy.mode.replace('{mode}', m.name)}
                    inputMode="decimal"
                    placeholder={copy.amountPlaceholder}
                    value={e.amountText}
                    error={amountBad ? copy.badAmount : undefined}
                    data-testid={`pb-pay-${m.code}`}
                    onChange={(ev) => set(m.id, { amountText: ev.target.value })}
                  />
                  <Button
                    type="button"
                    variant="link"
                    aria-label={copy.fillLabel.replace('{mode}', m.name)}
                    onClick={() => fill(m.id)}
                  >
                    {copy.fill}
                  </Button>
                </div>
                {m.requiresReference && hasAmount ? (
                  <InputField
                    label={copy.reference.replace('{mode}', m.name)}
                    hideLabel
                    aria-label={copy.reference.replace('{mode}', m.name)}
                    placeholder={copy.reference.replace('{mode}', m.name)}
                    value={e.referenceNo}
                    maxLength={60}
                    data-testid={`pb-ref-${m.code}`}
                    onChange={(ev) => set(m.id, { referenceNo: ev.target.value })}
                  />
                ) : null}
              </div>
            );
          })}
      </div>
      {showCash ? (
        <div className="pb-pay-cash">
          <InputField
            label={copy.received}
            inputMode="decimal"
            value={received}
            onChange={(ev) => setReceived(ev.target.value)}
          />
          {change !== null ? (
            <p
              className="pb-change"
              data-testid="pb-change"
              ref={(line) => line?.scrollIntoView?.({ block: 'nearest' })}
            >
              {copy.change}: <strong>{formatPaise(change)}</strong>
            </p>
          ) : null}
        </div>
      ) : null}
      <dl className="pb-sum">
        {paid !== null && paid > 0 ? (
          <div>
            <dt>{copy.paid}</dt>
            <dd data-testid="pb-paid">{formatPaise(paid)}</dd>
          </div>
        ) : null}
        <div>
          <dt>{copy.due}</dt>
          <dd data-testid="pb-credit">{bad ? '' : formatPaise(left)}</dd>
        </div>
      </dl>
      {onCredit ? <p className="type-small text-muted-foreground">{copy.dueHint}</p> : null}
      {over ? (
        <p role="alert" className="type-small text-destructive">
          {copy.over}
        </p>
      ) : null}
    </section>
  );
}
