'use client';

import { Alert } from '@/components/ui/alert';
import { useEffect, useRef, useState } from 'react';
import { PaymentLines } from '@/components/opd/payment-lines';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { whole } from '@/components/ui/facts';
import { InputField } from '@/components/ui/field';
import { FormActions } from '@/components/ui/form-blocks';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { newIdempotencyKey, opdErrorMessageFor } from '@/lib/opd/client';
import { billTests } from '@/lib/opd/tests-client';
import {
  choicesSignature,
  DEFAULT_CHOICE,
  planBilling,
  type TestChoice,
} from '@/lib/opd/tests-billing';
import type { BillTestsResponse, NotTakenPayload, PendingVisit } from '@/lib/opd/tests-types';
import type { PaymentModesResponse } from '@/lib/opd/types';
import { usePaymentRows } from '@/lib/opd/use-payment-rows';
import { printPaths } from '@/lib/print/direct-print';

const baseCopy = staffCopy.opd.tests.reception;
const payCopy = staffCopy.opd.newVisit;
const paidCopy = staffCopy.investigations.paid;

/** What the panel sends to bill the choices; OPD bills tests, Radiology passes its own call for scans. */
type SubmitBill = typeof billTests;
/** Marking not taken with no bill; only what is needed of the answer. */
type SubmitNotTaken = (
  visitId: string,
  notTaken: NotTakenPayload[],
) => Promise<{ ok: true } | { ok: false; code: string }>;
type Words = Record<keyof typeof baseCopy, string>;

/** Codes after which the list on screen is out of date: nothing was charged, look again. */
const RELOAD_CODES = new Set([
  'PRICE_CHANGED',
  'ORDERS_NOT_AVAILABLE',
  'VISIT_NOT_BILLABLE',
  'PATIENT_ADMITTED',
  'ORDERED_ON_ADMISSION',
]);

/**
 * Billing the tests of ONE visit: the patient takes some tests (ticked, billed at the price shown)
 * and declines others (unticked, with a reason, never billed). The payment box is the same as on
 * the New visit screen. One idempotency key per attempt: kept while the same choices are retried,
 * dropped as soon as a choice, a reason, a price or a payment row changes, so a double click or a
 * retry can never bill twice. The server sends the total this screen showed back as a safety check.
 */
export function TestsBillPanel({
  visit,
  paymentModes,
  onBilled,
  onReload,
  onClose,
  submitBill = billTests,
  submitNotTaken,
  onDeclined,
  printPath = printPaths.testsReceipt,
  wording,
  scansLocked = false,
}: {
  visit: PendingVisit;
  paymentModes: Omit<PaymentModesResponse, 'defaultCode'> & { defaultCode: string };
  onBilled: (result: BillTestsResponse) => void;
  onReload: () => void;
  onClose: () => void;
  /** Radiology bills scans through its own route; the default is the OPD tests bill. */
  submitBill?: SubmitBill;
  /** Set where tests may be marked not taken with no bill (when the patient takes none). */
  submitNotTaken?: SubmitNotTaken;
  onDeclined?: () => void;
  /** The bare page that prints the receipt of the bill just made. */
  printPath?: (visitId: string, billId: string) => string;
  /** Words that differ (scans instead of tests); the rest are the OPD words. */
  wording?: Partial<Words>;
  /** Without the scan collecting right a scan is neither billed nor marked not taken here. */
  scansLocked?: boolean;
}) {
  const copy: Words = wording ? { ...baseCopy, ...wording } : baseCopy;
  const [choices, setChoices] = useState<Record<string, TestChoice | undefined>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // after the money is taken the same panel says Paid and offers the receipt (no new page)
  const [paid, setPaid] = useState<BillTestsResponse | null>(null);
  const [declined, setDeclined] = useState(false);
  const [atCounter, setAtCounter] = useState(false);
  const [chargeAgain, setChargeAgain] = useState(false);
  const keyRef = useRef<string | null>(null);
  const inFlight = useRef(false);

  const isLocked = (order: PendingVisit['orders'][number]) =>
    scansLocked && order.category === 'RADIOLOGY';
  const plan = planBilling(visit.orders, choices, isLocked);
  // ticked tests that an inpatient order has already charged to the admission
  const twice = visit.orders.filter((o) => o.onAdmission && plan.orderIds.includes(o.id));
  const pay = usePaymentRows({
    modes: paymentModes.items,
    defaultCode: paymentModes.defaultCode,
    maxLines: paymentModes.maxLines,
    totalPaise: plan.totalPaise,
  });

  // Any change of what would be sent is a new request: it gets a new key. (A message stays until
  // the receptionist acts: a reloaded price must not wipe the reason it was reloaded.)
  const signature = choicesSignature(plan);
  useEffect(() => {
    keyRef.current = null;
  }, [signature, pay.version]);

  function choose(orderId: string, patch: Partial<TestChoice>) {
    setError(null);
    setChoices((cur) => ({ ...cur, [orderId]: { ...(cur[orderId] ?? DEFAULT_CHOICE), ...patch } }));
  }

  const declining = plan.declineOnly && submitNotTaken !== undefined;

  async function decline() {
    if (inFlight.current || !declining) {
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    const result = await submitNotTaken(visit.visitId, plan.notTaken);
    if (result.ok) {
      setDeclined(true);
      onDeclined?.();
      return; // stay locked: this panel now says it is done
    }
    if (RELOAD_CODES.has(result.code)) {
      onReload();
    }
    setError(opdErrorMessageFor(result.code));
    inFlight.current = false;
    setSubmitting(false);
  }

  async function submit() {
    if (inFlight.current || !plan.ok || (plan.totalPaise > 0 && !pay.plan.ok)) {
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    const key = keyRef.current ?? (keyRef.current = newIdempotencyKey());
    const result = await submitBill(visit.visitId, {
      idempotencyKey: key,
      orderIds: plan.orderIds,
      ...(plan.notTaken.length > 0 ? { notTaken: plan.notTaken } : {}),
      expectedTotalPaise: plan.totalPaise,
      ...(visit.inpatient && atCounter ? { confirmAdmitted: true } : {}),
      ...(twice.length > 0 && chargeAgain ? { confirmOrdered: true } : {}),
      // Free tests take no payment at all (the API refuses a list for them).
      ...(plan.totalPaise > 0 ? { payments: pay.plan.payments } : {}),
    });
    if (result.ok) {
      setPaid(result.data);
      onBilled(result.data);
      return; // stay locked: this panel now shows the receipt
    }
    if (RELOAD_CODES.has(result.code)) {
      // Nothing was charged. Show the list as it is now before anything is collected.
      keyRef.current = null;
      onReload();
    }
    setError(opdErrorMessageFor(result.code));
    inFlight.current = false;
    setSubmitting(false);
  }

  const cashOnly = pay.rows.length === 1 && pay.rows[0]!.modeCode === paymentModes.defaultCode;
  const payLabel =
    plan.totalPaise > 0
      ? (cashOnly ? payCopy.takeCash : payCopy.takePayment).replace(
          '{amount}',
          formatPaise(plan.totalPaise),
        )
      : copy.createFree;
  // only scans this person cannot decide: the line under each says why, so no other message
  const problem =
    declining || visit.orders.every(isLocked)
      ? null
      : plan.problem === 'NONE_TAKEN'
        ? copy.noneTaken
        : plan.problem === 'REASON_MISSING'
          ? copy.reasonNeeded
          : null;
  const unconfirmed =
    Boolean(visit.inpatient) && (!atCounter || (twice.length > 0 && !chargeAgain));
  const payBlocked =
    !declining && (unconfirmed || !plan.ok || (plan.totalPaise > 0 && !pay.plan.ok));

  if (declined) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{copy.declinedTitle}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-[var(--space-3)]">
          <p role="status" className="type-label">
            {fill(copy.declinedLine, { name: visit.patient.name })}
          </p>
          <div>
            <Button type="button" variant="outline" className="touch-target" onClick={onClose}>
              {paidCopy.done}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (paid) {
    const receipt = paid.bill.receipts?.[0];
    return (
      <Card>
        <CardHeader>
          <CardTitle>{paid.bill.paidPaise > 0 ? paidCopy.title : paidCopy.titleFree}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-[var(--space-3)]">
          <p role="status" className="type-label">
            {fill(paidCopy.line, { name: visit.patient.name, bill: paid.bill.billNumber })}
            {receipt ? ` · ${fill(paidCopy.receipt, { number: receipt.receiptNumber })}` : ''}
          </p>
          {paid.bill.paidPaise > 0 ? (
            <p className="type-label-strong">
              {fill(paidCopy.amount, { amount: formatPaise(paid.bill.paidPaise) })}
            </p>
          ) : null}
          {paid.scans && paid.scans.length > 0 ? (
            <p className="type-small text-muted-foreground">{paidCopy.scanNote}</p>
          ) : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <DirectPrintButton
              path={printPath(paid.visitId, paid.bill.id)}
              label={paidCopy.printReceipt}
              variant="default"
              size="default"
            />
            <Button type="button" variant="outline" className="touch-target" onClick={onClose}>
              {paidCopy.done}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{fill(copy.panelTitle, { name: visit.patient.name })}</CardTitle>
        <p className="type-small text-muted-foreground">
          {whole(visit.patient.uhid)} ·{' '}
          {visit.doctor?.name ?? staffCopy.investigations.scanOrder.walkIn}
          {visit.token ? ` · ${visit.token}` : ''}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-[var(--space-3)]">
        {visit.inpatient ? (
          <Alert tone="warning">
            <span className="block">
              {fill(staffCopy.investigations.admitted.line, { ip: visit.inpatient.ipNumber })}
            </span>
            <Checkbox
              label={staffCopy.investigations.admitted.confirm}
              checked={atCounter}
              disabled={submitting}
              onChange={(e) => setAtCounter(e.target.checked)}
            />
            {twice.length > 0 ? (
              <>
                <span className="block">
                  {fill(staffCopy.investigations.admitted.charged, {
                    names: twice.map((o) => o.name).join(', '),
                  })}
                </span>
                <Checkbox
                  label={staffCopy.investigations.admitted.again}
                  checked={chargeAgain}
                  disabled={submitting}
                  onChange={(e) => setChargeAgain(e.target.checked)}
                />
              </>
            ) : null}
          </Alert>
        ) : null}
        <ul className="rad-bill-lines" aria-label={copy.testsHeading}>
          {visit.orders.map((order) => {
            const choice = choices[order.id] ?? DEFAULT_CHOICE;
            const unpriced = order.pricePaise === null;
            const locked = isLocked(order);
            return (
              <li key={order.id} className="flex flex-col gap-[var(--space-1)]">
                <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
                  <label className="flex items-center gap-[var(--space-2)]">
                    <input
                      type="checkbox"
                      checked={!unpriced && !locked && choice.taken}
                      disabled={unpriced || locked || submitting}
                      aria-label={fill(copy.takeLabel, { name: order.name })}
                      onChange={(e) => choose(order.id, { taken: e.target.checked })}
                    />
                    <span className="type-label-strong">{order.name}</span>
                  </label>
                  {unpriced ? (
                    <span className="type-small text-destructive">{copy.priceNotSet}</span>
                  ) : (
                    <span className="type-label">{formatPaise(order.pricePaise!)}</span>
                  )}
                </div>
                {locked ? (
                  <p className="type-small text-muted-foreground">
                    {staffCopy.investigations.scanNeedsRight}
                  </p>
                ) : unpriced || !choice.taken ? (
                  <InputField
                    label={fill(unpriced ? copy.unpricedReasonLabel : copy.reasonLabel, {
                      name: order.name,
                    })}
                    value={choice.reason}
                    disabled={submitting}
                    autoComplete="off"
                    onChange={(e) => choose(order.id, { reason: e.target.value })}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
        <p className="type-label-strong">
          {copy.totalCaption}: {formatPaise(plan.totalPaise)}
        </p>
        {problem ? (
          <p role="status" className="type-label text-muted-foreground">
            {problem}
          </p>
        ) : null}
        {plan.ok && plan.totalPaise > 0 ? (
          <PaymentLines
            modes={paymentModes.items}
            maxLines={paymentModes.maxLines}
            drafts={pay.rows}
            remainingPaise={pay.plan.remainingPaise}
            complete={pay.plan.ok}
            disabled={submitting}
            onMode={(id, code) => {
              setError(null);
              pay.setMode(id, code);
            }}
            onAmount={(id, text) => {
              setError(null);
              pay.setAmount(id, text);
            }}
            onReference={(id, text) => {
              setError(null);
              pay.setReference(id, text);
            }}
            onAdd={() => {
              setError(null);
              pay.addRow();
            }}
            onRemove={(id) => {
              setError(null);
              pay.removeRow(id);
            }}
          />
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <FormActions footer>
          <Button
            type="button"
            variant="outline"
            className="touch-target"
            disabled={submitting}
            onClick={onClose}
          >
            {copy.close}
          </Button>
          <Button
            type="button"
            className="touch-target"
            disabled={submitting || payBlocked}
            aria-busy={submitting}
            onClick={() => void (declining ? decline() : submit())}
          >
            {submitting ? payCopy.saving : declining ? copy.markNotTaken : payLabel}
          </Button>
        </FormActions>
      </CardContent>
    </Card>
  );
}
