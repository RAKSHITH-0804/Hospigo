'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { InputField, SelectField } from '@/components/ui/field';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { dayInZone, formatDate, hospitalTimeZone } from '@/lib/format-datetime';
import { billingGet, billingSend, newAttemptKey } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import {
  inputOfPaise,
  paiseOfInput,
  unitText,
  type UnitLevel,
} from '@/lib/pharmacy/billing-format';
import type { SaleView } from '@/lib/pharmacy/bills-types';
import type { PaymentMode } from '@/lib/pharmacy/counter-types';
import type { ReturnView, SaleReturnsAnswer } from '@/lib/pharmacy/returns-types';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';

const copy = staffCopy.pharmacy.billing.returns.page;
const units = staffCopy.pharmacy.billing.units;

type LineState = { unit: UnitLevel; quantity: string; disposition: 'RESTOCK' | 'DAMAGED' };

/** The units a line can be returned in: single units, or the unit it was sold in. */
const unitsFor = (sold: UnitLevel): UnitLevel[] => (sold === 'LOOSE' ? ['LOOSE'] : ['LOOSE', sold]);

/**
 * Return items of a bill. Step 1: choose the quantities, say why, press Continue. The API works out the refund (a bill
 * that is not fully paid has its due lowered first); when money must go back the screen asks how, for exactly that
 * amount, and the return is made. Expired batches go to write-off by themselves.
 */
export function ReturnScreen({
  bill,
  earlier,
}: {
  bill: SaleView;
  earlier: SaleReturnsAnswer['items'];
}) {
  const today = dayInZone(new Date(), hospitalTimeZone());
  const [lines, setLines] = useState<Record<number, LineState>>(() =>
    Object.fromEntries(
      bill.lines.map((l) => [
        l.lineNo,
        { unit: l.unit, quantity: '', disposition: 'RESTOCK' as const },
      ]),
    ),
  );
  const [reason, setReason] = useState('');
  const [refundDue, setRefundDue] = useState<number | null>(null);
  const [modes, setModes] = useState<PaymentMode[]>([]);
  const [entries, setEntries] = useState<
    Record<string, { amountText: string; referenceNo: string }>
  >({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Record<number, string>>({});
  const [done, setDone] = useState<ReturnView | null>(null);
  const attempt = useRef<{ sig: string; key: string } | null>(null);
  const submitting = useRef(false);

  const set = (lineNo: number, p: Partial<LineState>) => {
    setLines((all) => ({ ...all, [lineNo]: { ...all[lineNo]!, ...p } }));
    setRefundDue(null);
    setError(null);
    setProblems({});
  };

  useEffect(() => {
    if (refundDue === null || modes.length > 0) return;
    const controller = new AbortController();
    void billingGet<{ items: PaymentMode[] }>(
      'counter/payment-modes',
      undefined,
      controller.signal,
    ).then((res) => {
      if (!controller.signal.aborted && res.ok) setModes(res.data.items);
    });
    return () => controller.abort();
  }, [refundDue, modes.length]);

  const sortedModes = useMemo(
    () => [...modes].sort((a, b) => Number(b.code === 'CASH') - Number(a.code === 'CASH')),
    [modes],
  );
  const open = bill.lines.some((l) => l.quantityUnits - l.returnedUnits > 0);
  const chosen = bill.lines.filter((l) => lines[l.lineNo]!.quantity.trim() !== '');
  const quantityBad = chosen.some(
    (l) =>
      !/^\d{1,6}$/.test(lines[l.lineNo]!.quantity.trim()) || Number(lines[l.lineNo]!.quantity) < 1,
  );

  let giving = 0;
  let amountBad = false;
  for (const m of sortedModes) {
    const t = (entries[m.id]?.amountText ?? '').trim();
    if (t === '') continue;
    const p = paiseOfInput(t);
    if (p === null) amountBad = true;
    else giving += p;
  }

  async function submit(withRefunds: boolean) {
    if (submitting.current) return;
    if (chosen.length === 0 || quantityBad) {
      setError(quantityBad ? copy.badQuantity : copy.noLines);
      return;
    }
    if (reason.trim() === '') {
      setError(copy.needReason);
      return;
    }
    if (withRefunds && (amountBad || giving !== refundDue)) {
      setError(
        amountBad
          ? copy.badAmount
          : copy.refundMust.replace('{amount}', formatPaise(refundDue ?? 0)),
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError(null);
    setProblems({});
    const refunds = withRefunds
      ? sortedModes
          .map((m) => ({ m, p: paiseOfInput((entries[m.id]?.amountText ?? '').trim()) ?? 0 }))
          .filter(({ p }) => p > 0)
          .map(({ m, p }) => ({
            paymentModeId: m.id,
            amountPaise: p,
            referenceNo:
              (entries[m.id]?.referenceNo ?? '').trim() === ''
                ? null
                : entries[m.id]!.referenceNo.trim(),
          }))
      : [];
    const body = {
      reason: reason.trim(),
      lines: chosen.map((l) => ({
        lineNo: l.lineNo,
        unit: lines[l.lineNo]!.unit,
        quantity: Number(lines[l.lineNo]!.quantity),
        disposition: lines[l.lineNo]!.disposition,
      })),
      refunds,
    };
    const sig = JSON.stringify(body);
    if (!attempt.current || attempt.current.sig !== sig)
      attempt.current = { sig, key: newAttemptKey('ret') };
    const res = await billingSend<ReturnView>('POST', `sales/${bill.id}/returns`, {
      ...body,
      idempotencyKey: attempt.current.key,
    });
    submitting.current = false;
    setBusy(false);
    if (res.ok) {
      setDone(res.data);
      return;
    }
    if (res.reason === 'REFUND_MISMATCH' && typeof res.refundPaise === 'number') {
      setRefundDue(res.refundPaise);
      setEntries({});
      return;
    }
    const m = /^lines\.(\d+)/.exec(res.field ?? '');
    const lineNo = m ? chosen[Number(m[1])]?.lineNo : undefined;
    if (lineNo !== undefined) setProblems({ [lineNo]: billingErrorMessage(res) });
    else setError(billingErrorMessage(res));
  }

  const hasRefund = (done?.refundPaise ?? 0) > 0;
  const hasDueCut = (done?.dueReductionPaise ?? 0) > 0;
  if (done) {
    return (
      <section className="pb-panel pb-return-card" data-testid="pb-return-done">
        <h2 className="type-section-title">{copy.done}</h2>
        <p data-testid="pb-return-number">
          {copy.doneNumber.replace('{number}', done.creditNoteNumber)}
        </p>
        <p>{copy.doneTotal.replace('{total}', formatPaise(done.totalPaise))}</p>
        {hasRefund ? (
          <p>{copy.doneRefund.replace('{refund}', formatPaise(done.refundPaise))}</p>
        ) : null}
        {hasDueCut ? (
          <p>{copy.doneDue.replace('{due}', formatPaise(done.dueReductionPaise))}</p>
        ) : null}
        <div className="ph-dialog-foot">
          <Link href={pharmacyTabHref('bills')} className={buttonVariants({ variant: 'outline' })}>
            {copy.back}
          </Link>
          <Link
            href={`/app/pharmacy/returns/${done.id}/print`}
            target="_blank"
            className={buttonVariants({ variant: 'default' })}
            data-testid="pb-return-print"
          >
            {copy.printNote}
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="form-card pb-return-card" data-testid="pb-return">
      <CardHeading className="ui-panel-title">
        {copy.billLine
          .replace('{number}', bill.saleNumber)
          .replace('{customer}', bill.customerName ?? copy.walkIn)}
      </CardHeading>
      {bill.duePaise !== 0 ? <Alert tone="info">{copy.creditBill}</Alert> : null}
      {earlier.length !== 0 ? (
        <div>
          <p className="type-label">{copy.earlier}</p>
          <ul className="pb-facts-list">
            {earlier.map((e) => (
              <li key={e.id}>
                {copy.earlierLine
                  .replace('{number}', e.creditNoteNumber)
                  .replace('{total}', formatPaise(e.totalPaise))}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!open ? <Alert tone="info">{copy.nothingLeft}</Alert> : null}
      <div className="pb-lines-head pb-return-head" aria-hidden="true">
        <span>{copy.columns.medicine}</span>
        <span>{copy.columns.unit}</span>
        <span>{copy.columns.quantity}</span>
        <span>{copy.columns.what}</span>
      </div>
      <ul className="pb-lines pb-return-lines">
        {bill.lines.map((l) => {
          const left = l.quantityUnits - l.returnedUnits;
          const canReturnLine = left > 0;
          const st = lines[l.lineNo]!;
          const expired = l.expiryDate < today;
          return (
            <li key={l.lineNo} className="pb-line-wrap" data-testid="pb-return-line">
              <div className="pb-line">
                <div className="pb-line-name">
                  <span className="font-medium">{l.medicineName}</span>
                  <span className="type-small text-muted-foreground">
                    {l.batchNumber} · {formatDate(l.expiryDate)} · {copy.columns.sold}:{' '}
                    {unitText(l.unit, l.quantity)}
                    {l.returnedUnits !== 0 ? ` · ${copy.columns.returned}: ${l.returnedUnits}` : ''}
                  </span>
                  {expired ? <Badge variant="navy">{copy.expiredAuto}</Badge> : null}
                </div>
                {canReturnLine ? (
                  <>
                    <SelectField
                      label={copy.columns.unit}
                      hideLabel
                      aria-label={`${copy.columns.unit} ${l.medicineName}`}
                      value={st.unit}
                      onChange={(e) => set(l.lineNo, { unit: e.target.value as UnitLevel })}
                    >
                      {unitsFor(l.unit).map((u) => (
                        <option key={u} value={u}>
                          {units[u]}
                        </option>
                      ))}
                    </SelectField>
                    <InputField
                      label={copy.columns.quantity}
                      hideLabel
                      aria-label={`${copy.columns.quantity} ${l.medicineName}`}
                      inputMode="numeric"
                      value={st.quantity}
                      placeholder="0"
                      data-testid="pb-return-qty"
                      onChange={(e) => set(l.lineNo, { quantity: e.target.value })}
                    />
                    {expired ? null : (
                      <SelectField
                        label={copy.columns.what}
                        hideLabel
                        aria-label={`${copy.columns.what} ${l.medicineName}`}
                        value={st.disposition}
                        onChange={(e) =>
                          set(l.lineNo, { disposition: e.target.value as 'RESTOCK' | 'DAMAGED' })
                        }
                      >
                        <option value="RESTOCK">{copy.restock}</option>
                        <option value="DAMAGED">{copy.damaged}</option>
                      </SelectField>
                    )}
                  </>
                ) : null}
              </div>
              {problems[l.lineNo] ? (
                <p
                  role="alert"
                  className="type-small text-destructive"
                  data-testid="pb-return-problem"
                >
                  {problems[l.lineNo]}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      <InputField
        label={copy.reason}
        hint={copy.reasonHint}
        value={reason}
        maxLength={200}
        onChange={(e) => {
          setReason(e.target.value);
          setRefundDue(null);
        }}
        data-testid="pb-return-reason"
      />
      {refundDue !== null ? (
        <section className="pb-panel" data-testid="pb-refund">
          <h2 className="type-section-title">{copy.refundTitle}</h2>
          <p data-testid="pb-refund-due">
            {copy.refundDue.replace('{amount}', formatPaise(refundDue))}
          </p>
          <div className="pb-pay-rows">
            {sortedModes.map((m) => {
              const e = entries[m.id] ?? { amountText: '', referenceNo: '' };
              const has = e.amountText.trim() !== '' && paiseOfInput(e.amountText) !== null;
              const setEntry = (p: Partial<typeof e>) =>
                setEntries((all) => ({ ...all, [m.id]: { ...e, ...p } }));
              return (
                <div key={m.id} className="pb-pay-row">
                  <div className="pb-pay-amount">
                    <span className="pb-pay-label">{m.name}</span>
                    <InputField
                      label={copy.mode.replace('{mode}', m.name)}
                      hideLabel
                      aria-label={copy.mode.replace('{mode}', m.name)}
                      inputMode="decimal"
                      value={e.amountText}
                      data-testid={`pb-refund-${m.code}`}
                      onChange={(ev) => setEntry({ amountText: ev.target.value })}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setEntry({ amountText: inputOfPaise(refundDue) })}
                    >
                      {copy.fill}
                    </Button>
                  </div>
                  {m.requiresReference && has ? (
                    <InputField
                      label={copy.reference.replace('{mode}', m.name)}
                      hideLabel
                      aria-label={copy.reference.replace('{mode}', m.name)}
                      placeholder={copy.reference.replace('{mode}', m.name)}
                      value={e.referenceNo}
                      maxLength={60}
                      data-testid={`pb-refund-ref-${m.code}`}
                      onChange={(ev) => setEntry({ referenceNo: ev.target.value })}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
          <p>
            {copy.refundTotal}: <strong>{amountBad ? '' : formatPaise(giving)}</strong>
          </p>
        </section>
      ) : null}
      {error ? (
        <div data-testid="pb-return-error">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
      <div className="ph-dialog-foot">
        <Link href={pharmacyTabHref('bills')} className={buttonVariants({ variant: 'outline' })}>
          {copy.back}
        </Link>
        {refundDue === null ? (
          <Button
            type="button"
            disabled={busy || !open}
            onClick={() => void submit(false)}
            data-testid="pb-return-continue"
          >
            {busy ? copy.working : copy.work}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => setRefundDue(null)}>
              {copy.changeLines}
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => void submit(true)}
              data-testid="pb-return-make"
            >
              {busy ? copy.makeBusy : copy.make}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
