'use client';

import Link from 'next/link';
import { Check, FileText, Plus, Printer } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { PageHeader } from '@/components/ui/page-header';
import { Workspace } from '@/components/ui/workspace';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';
import { CounterBasket } from '@/components/pharmacy/counter/counter-basket';
import {
  CounterCustomerBox,
  EMPTY_CUSTOMER,
  type CustomerState,
} from '@/components/pharmacy/counter/counter-customer';
import { CounterPayment } from '@/components/pharmacy/counter/counter-payment';
import { CounterRegisterDialog } from '@/components/pharmacy/counter/counter-register-dialog';
import { CounterSearch } from '@/components/pharmacy/counter/counter-search';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { billingSend, newAttemptKey } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { billAutoPrintHref } from '@/lib/pharmacy/billing-links';
import { paiseOfInput } from '@/lib/pharmacy/billing-format';
import {
  addToBasket,
  emptyRegister,
  newLine,
  paidOf,
  paymentsBody,
  quotable,
  registerBody,
  registerComplete,
  saleBody,
  type SaleOptions,
} from '@/lib/pharmacy/counter-basket';
import type {
  BasketLine,
  CounterMedicine,
  CounterPrefill,
  PaymentEntry,
  PaymentMode,
  Quote,
  QuoteLine,
  RegisterEntry,
  SaleResult,
} from '@/lib/pharmacy/counter-types';
import { COUNTER_HREF } from '@/lib/pharmacy/billing-links';

const copy = staffCopy.pharmacy.billing.counter;
const shortcuts = staffCopy.pharmacy.billing.counter.shortcuts;
const QUOTE_WAIT_MS = 250;

export type CounterCan = {
  priceChange: boolean;
  discount: boolean;
  offers: boolean;
  customers: boolean;
  /** may set a GST rate (the Set GST link of a blocked medicine) */
  setGst: boolean;
  /** may change the business profile (Settings, Pharmacy, Business profile) */
  setProfile?: boolean;
  /** may open the prescriptions of the doctors (the shortcut beside the title) */
  inbox?: boolean;
  /** may open the list of bills (the shortcut beside the title) */
  bills?: boolean;
};

type QuoteState = {
  quote: Quote | null;
  /** The body the quote was worked out for; the quote is current only while this equals the body now. */
  forSig: string | null;
  keys: string[];
  error: string | null;
  problems: Record<string, string>;
};

/** `lines.3.quantity` -> 3 */
/**
 * True when the call may have reached the API without its answer coming back (no answer at all, or a server error): the
 * bill may exist. A clear refusal (400, 403, 404, 409, 429 ...) means nothing was made.
 */
const outcomeUnknown = (res: { status: number; code?: string }): boolean =>
  res.status === 0 || res.status >= 500;

const lineIndexOf = (field: string | undefined): number | null => {
  const m = field ? /^lines\.(\d+)(?:\.|$)/.exec(field) : null;
  return m ? Number(m[1]) : null;
};

/**
 * The counter. The basket lives in memory only (nothing is stored in the browser). Every change asks the API for a
 * quote (debounced, stale answers dropped); the numbers on screen are the quote's. The bill is made with one
 * idempotency key per attempt: a retry of the same basket reuses it, a changed basket gets a new one.
 */
const PROFILE_SETTINGS_HREF = '/app/settings/pharmacy-profile';
const profileMissingText = staffCopy.pharmacy.billing.errors.reasons.PROFILE_MISSING;

export function CounterScreen({
  modes,
  can,
  prefill,
}: {
  modes: PaymentMode[];
  can: CounterCan;
  prefill?: CounterPrefill;
}) {
  // the prescription of this sale (a new sale after it is a walk-in again)
  const [rx, setRx] = useState<CounterPrefill | undefined>(prefill);
  const [lines, setLines] = useState<BasketLine[]>(() =>
    (prefill?.items ?? []).map((i) => ({
      ...newLine(i.medicine, i.quantity, i.unit),
      prescriptionItemId: i.prescriptionItemId,
      prescribedText: i.prescribed,
    })),
  );
  const [customer, setCustomer] = useState<CustomerState>(() =>
    prefill
      ? {
          ...EMPTY_CUSTOMER,
          walkInName: prefill.patientName,
          walkInPhone: prefill.patientPhone ?? '',
          doctor: prefill.doctorName,
        }
      : EMPTY_CUSTOMER,
  );
  const [payments, setPayments] = useState<PaymentEntry[]>([]);
  const [register, setRegister] = useState<Record<string, RegisterEntry>>({});
  const [askRegister, setAskRegister] = useState(false);
  const [q, setQ] = useState<QuoteState>({
    quote: null,
    forSig: null,
    keys: [],
    error: null,
    problems: {},
  });
  const [pricing, setPricing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitProblems, setSubmitProblems] = useState<Record<string, string>>({});
  const [done, setDone] = useState<SaleResult | null>(null);
  // the answer to "make the bill" never arrived: the bill may or may not exist. The basket stays locked and the same
  // key is asked again, until the API gives an answer.
  const [unsure, setUnsure] = useState(false);
  const [askClear, setAskClear] = useState(false);
  // bumped by reset: the payment box starts again, with its own "Cash received"
  const [saleNo, setSaleNo] = useState(0);
  const submittingRef = useRef(false);
  const attempt = useRef<{ key: string; sig: string } | null>(null);

  const options: SaleOptions = useMemo(
    () => ({
      // a prescription brings its own patient: no customer is sent then
      customer: rx
        ? null
        : customer.picked
          ? { id: customer.picked.id }
          : {
              ...(customer.walkInName.trim() !== '' ? { name: customer.walkInName.trim() } : {}),
              ...(customer.walkInPhone.trim() !== '' ? { phone: customer.walkInPhone.trim() } : {}),
            },
      doctorName: customer.doctor,
      couponCode: customer.coupon,
      billDiscountText: customer.billDiscount,
      billDiscountReason: customer.billDiscountReason,
      prescriptionId: rx?.prescriptionId ?? null,
    }),
    [customer, rx],
  );

  const quoted = useMemo(() => quotable(lines), [lines]);
  const quoteSig = useMemo(
    () => JSON.stringify(quoted.length === 0 ? null : saleBody(quoted, options)),
    [quoted, options],
  );

  // ---- the quote: debounced, the answer of an older basket is dropped
  useEffect(() => {
    if (quoted.length === 0) {
      setQ({ quote: null, forSig: null, keys: [], error: null, problems: {} });
      setPricing(false);
      return;
    }
    const controller = new AbortController();
    const keys = quoted.map((l) => l.key);
    setPricing(true);
    const timer = setTimeout(() => {
      void billingSend<Quote>('POST', 'sales/quote', JSON.parse(quoteSig), controller.signal).then(
        (res) => {
          if (controller.signal.aborted) return;
          setPricing(false);
          if (res.ok) {
            setQ({ quote: res.data, forSig: quoteSig, keys, error: null, problems: {} });
            return;
          }
          const index = lineIndexOf(res.field);
          const message = billingErrorMessage(res);
          setQ(() => ({
            quote: null,
            forSig: null,
            keys,
            error: index === null ? message : null,
            problems: index !== null && keys[index] ? { [keys[index]]: message } : {},
          }));
        },
      );
    }, QUOTE_WAIT_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [quoted, quoteSig]);

  const quoteByKey = useMemo(() => {
    const out: Record<string, QuoteLine | undefined> = {};
    if (q.quote) {
      for (const ql of q.quote.lines) {
        const key = q.keys[ql.inputIndex];
        if (key) out[key] = ql;
      }
    }
    return out;
  }, [q]);

  // units that go out as stock not yet entered, summed over the batches of one basket line
  const shortByKey = useMemo(() => {
    const out: Record<string, { entered: number; short: number }> = {};
    if (q.quote) {
      for (const ql of q.quote.lines) {
        const key = q.keys[ql.inputIndex];
        if (!key || !ql.stockShortUnits) continue;
        const seen = out[key] ?? { entered: 0, short: 0 };
        out[key] = {
          entered: seen.entered + (ql.stockEnteredUnits ?? 0),
          short: seen.short + ql.stockShortUnits,
        };
      }
    }
    return out;
  }, [q]);

  const current = q.quote !== null && q.forSig === quoteSig;
  const total = current && q.quote ? q.quote.totals.totalPaise : 0;
  // "wait for the bill" is gone once the bill is worked out
  useEffect(() => {
    if (current) setSubmitError((e) => (e === copy.submit.waitQuote ? null : e));
  }, [current]);
  const totals = q.quote?.totals;

  const changeLines = useCallback((next: BasketLine[]) => {
    setLines(next);
    setSubmitError(null);
    setSubmitProblems({});
  }, []);

  function pick(m: CounterMedicine) {
    changeLines(addToBasket(lines, m));
  }

  const registerLines = useMemo(
    () =>
      lines
        .filter((l) => quoteByKey[l.key]?.needsRegister)
        .map((l) => ({ key: l.key, name: l.medicine.name })),
    [lines, quoteByKey],
  );

  /** What stops the bill before it is sent (the API still checks all of it). */
  function blocker(): string | null {
    if (lines.length === 0) return copy.submit.noLines;
    if (quoted.length !== lines.length) return copy.submit.fixLines;
    for (const l of lines) {
      if (
        l.priceText.trim() !== '' &&
        (paiseOfInput(l.priceText) === null || l.priceReason.trim() === '')
      )
        return copy.submit.reasonNeeded;
      if (
        l.discountText.trim() !== '' &&
        (paiseOfInput(l.discountText) === null || l.discountReason.trim() === '')
      )
        return copy.submit.reasonNeeded;
    }
    if (!current) return copy.submit.waitQuote;
    const paid = paidOf(payments);
    if (paid === null) return staffCopy.pharmacy.billing.counter.pay.badAmount;
    if (paid > total) return staffCopy.pharmacy.billing.counter.pay.over;
    return null;
  }

  async function submit(entries: Record<string, RegisterEntry>) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setSubmitProblems({});
    const body = {
      ...saleBody(quoted, options),
      register: registerLines.map((rl) => {
        const index = quoted.findIndex((l) => l.key === rl.key);
        return registerBody(index, entries[rl.key] ?? emptyRegister());
      }),
      payments: paymentsBody(payments),
    };
    const sig = JSON.stringify(body);
    if (!attempt.current || attempt.current.sig !== sig) {
      attempt.current = { key: newAttemptKey('sale'), sig };
    }
    const res = await billingSend<SaleResult>('POST', 'sales', {
      ...body,
      idempotencyKey: attempt.current.key,
    });
    submittingRef.current = false;
    setSubmitting(false);
    if (!res.ok && outcomeUnknown(res)) {
      setUnsure(true);
      setSubmitError(copy.submit.unsure);
      return;
    }
    setUnsure(false);
    if (!res.ok) {
      const index = lineIndexOf(res.field);
      const message = billingErrorMessage(res);
      const key = index !== null ? quoted[index]?.key : undefined;
      if (key) setSubmitProblems({ [key]: message });
      else setSubmitError(message);
      return;
    }
    setDone(res.data);
  }

  function onMake() {
    if (unsure) {
      void submit(register);
      return;
    }
    const stop = blocker();
    if (stop) {
      setSubmitError(stop);
      return;
    }
    const needed = registerLines.filter(
      (rl) => !registerComplete(register[rl.key], rx !== undefined),
    );
    if (needed.length > 0) {
      const seeded = { ...register };
      for (const rl of needed) {
        seeded[rl.key] =
          seeded[rl.key] ??
          emptyRegister(customer.picked?.name ?? customer.walkInName, customer.doctor);
      }
      setRegister(seeded);
      setAskRegister(true);
      return;
    }
    void submit(register);
  }

  function reset() {
    setLines([]);
    setCustomer(EMPTY_CUSTOMER);
    setPayments([]);
    setRegister({});
    setSubmitError(null);
    setSubmitProblems({});
    setDone(null);
    setRx(undefined);
    setUnsure(false);
    setAskClear(false);
    setSaleNo((n) => n + 1);
    attempt.current = null;
  }

  /** Medicines in the basket are not thrown away without a yes. */
  function askReset() {
    if (lines.length > 0) setAskClear(true);
    else reset();
  }

  // closing the page while the outcome is unknown would lose the key: ask first
  useEffect(() => {
    if (!unsure) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsure]);

  const problems = { ...q.problems, ...submitProblems };

  if (done) {
    return (
      <div className="section-stack">
        <PageHeader title={copy.title} description={copy.purpose} />
        <div className="pb-done pb-panel" data-testid="pb-done">
          <h2 className="type-section-title">{copy.done.title}</h2>
          <dl className="pb-sum">
            <div>
              <dt>{copy.done.number}</dt>
              <dd data-testid="pb-done-number">{done.saleNumber}</dd>
            </div>
            <div>
              <dt>{copy.done.total}</dt>
              <dd>{formatPaise(done.totalPaise)}</dd>
            </div>
            <div>
              <dt>{copy.done.paid}</dt>
              <dd>{formatPaise(done.paidPaise)}</dd>
            </div>
            {done.duePaise > 0 ? (
              <div>
                <dt>{copy.done.due}</dt>
                <dd>{formatPaise(done.duePaise)}</dd>
              </div>
            ) : null}
          </dl>
          {done.replay ? <Alert tone="info">{copy.done.replay}</Alert> : null}
          <div className="ph-dialog-foot">
            <Button type="button" variant="outline" onClick={reset} data-testid="pb-new-sale">
              {copy.done.newSale}
            </Button>
            <Link
              href={billAutoPrintHref(done.id)}
              className={buttonVariants({ variant: 'default' })}
              data-testid="pb-print"
              target="_blank"
            >
              <Printer aria-hidden="true" />
              {copy.done.print}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="section-stack" data-counter-href={COUNTER_HREF}>
      <PageHeader
        title={copy.title}
        description={copy.purpose}
        actions={
          <>
            <Button type="button" disabled={submitting || unsure} onClick={askReset}>
              <Plus aria-hidden="true" />
              {shortcuts.newSale}
            </Button>
            {can.inbox ? (
              <Link
                href={pharmacyTabHref('inbox')}
                className={buttonVariants({ variant: 'outline' })}
              >
                <FileText aria-hidden="true" />
                {shortcuts.prescriptions}
              </Link>
            ) : null}
            {can.bills ? (
              <Link
                href={pharmacyTabHref('bills')}
                className={buttonVariants({ variant: 'outline' })}
              >
                {shortcuts.bills}
              </Link>
            ) : null}
          </>
        }
      />
      {rx ? (
        <div data-testid="pb-prescription-banner">
          <Alert tone="info">
            {copy.prescription.banner
              .replace('{name}', rx.patientName)
              .replace('{doctor}', rx.doctorName)}
            {rx.items.some((i) => !i.quantityKnown)
              ? ` ${copy.prescription.quantityUnknown.replace(
                  '{names}',
                  rx.items
                    .filter((i) => !i.quantityKnown)
                    .map((i) => i.medicine.name)
                    .join(', '),
                )}`
              : ''}
          </Alert>
          {rx.skipped.length > 0 ? (
            <div className="pb-rx-skipped" data-testid="pb-rx-skipped">
              <Alert tone="warning">
                <p className="type-label-strong">{copy.prescription.skippedTitle}</p>
                <ul className="pb-rx-skipped-list">
                  {rx.skipped.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </Alert>
            </div>
          ) : null}
        </div>
      ) : null}
      {/* three columns: who it is for, the medicines, the money (reading order is the same on a phone) */}
      <Workspace layout="counter" className="pb-desk">
        <fieldset className="pb-desk-col pb-desk-customer" disabled={unsure}>
          <CounterCustomerBox
            value={customer}
            onChange={(next) => {
              setCustomer(next);
              setSubmitError(null);
            }}
            canPickCustomer={can.customers}
            canCoupon={can.offers}
            canBillDiscount={can.discount}
            fromPrescription={rx !== undefined}
          />
        </fieldset>
        <fieldset className="pb-desk-col pb-desk-main" disabled={unsure}>
          <section className="pb-panel" aria-labelledby="pb-add-title">
            <h2 id="pb-add-title" className="type-section-title">
              {copy.search.title}
            </h2>
            <CounterSearch onPick={pick} disabled={submitting} canSetGst={can.setGst} />
          </section>
          <section className="pb-panel pb-items" aria-labelledby="pb-basket-title">
            <h2 id="pb-basket-title" className="type-section-title">
              {copy.basket.title} ({lines.length})
            </h2>
            <CounterBasket
              lines={lines}
              quoteByKey={quoteByKey}
              shortByKey={shortByKey}
              problems={problems}
              canPrice={can.priceChange}
              canDiscount={can.discount}
              onChange={changeLines}
            />
            {q.error ? <Alert tone="danger">{q.error}</Alert> : null}
          </section>
        </fieldset>
        <aside className="pb-counter-side">
          <div className="pb-billcard">
            <section className="pb-panel pb-totals" aria-labelledby="pb-totals-title">
              <h2 id="pb-totals-title" className="type-section-title">
                {copy.totals.title}
              </h2>
              <dl className="pb-sum" data-pricing={pricing ? 'true' : undefined}>
                <div>
                  <dt>{copy.totals.items}</dt>
                  <dd>{lines.length}</dd>
                </div>
                {totals ? (
                  <>
                    <div>
                      <dt>{copy.totals.quantity}</dt>
                      <dd data-testid="pb-units">
                        {q.quote!.lines.reduce((n, l) => n + l.quantityUnits, 0)}
                      </dd>
                    </div>
                    <div>
                      <dt>{copy.totals.mrp}</dt>
                      <dd>{formatPaise(totals.mrpTotalPaise)}</dd>
                    </div>
                    {totals.discountPaise > 0 ? (
                      <div>
                        <dt>{copy.totals.discount}</dt>
                        <dd>{formatPaise(totals.discountPaise)}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt>{copy.totals.taxable}</dt>
                      <dd>{formatPaise(totals.taxablePaise)}</dd>
                    </div>
                    <div>
                      <dt>{copy.totals.gst}</dt>
                      <dd>{formatPaise(totals.gstPaise)}</dd>
                    </div>
                    {totals.roundOffPaise !== 0 ? (
                      <div>
                        <dt>{copy.totals.roundOff}</dt>
                        <dd>{formatPaise(totals.roundOffPaise)}</dd>
                      </div>
                    ) : null}
                    <div className="pb-grand">
                      <dt>{copy.totals.total}</dt>
                      <dd data-testid="pb-total">{formatPaise(totals.totalPaise)}</dd>
                    </div>
                  </>
                ) : lines.length === 0 ? (
                  <>
                    <div>
                      <dt>{copy.totals.quantity}</dt>
                      <dd data-testid="pb-units">0</dd>
                    </div>
                    <div>
                      <dt>{copy.totals.mrp}</dt>
                      <dd>{formatPaise(0)}</dd>
                    </div>
                    <div className="pb-grand">
                      <dt>{copy.totals.total}</dt>
                      <dd>{formatPaise(0)}</dd>
                    </div>
                  </>
                ) : null}
              </dl>
              {pricing ? (
                <p className="type-small text-muted-foreground" role="status">
                  {copy.totals.pricing}
                </p>
              ) : null}
              {q.quote?.offer?.name ? (
                <p className="type-small">
                  {copy.totals.offer.replace('{name}', q.quote.offer.name)}
                </p>
              ) : null}
            </section>
            <fieldset className="pb-lock" disabled={unsure}>
              <CounterPayment
                key={saleNo}
                modes={modes}
                entries={payments}
                totalPaise={total}
                onChange={setPayments}
              />
            </fieldset>
            {submitError ? (
              <div data-testid="pb-submit-error">
                <Alert tone="danger">
                  {submitError}
                  {can.setProfile && submitError === profileMissingText ? (
                    <>
                      {' '}
                      <Link href={PROFILE_SETTINGS_HREF} className="underline">
                        {copy.submit.openProfile}
                      </Link>
                    </>
                  ) : null}
                </Alert>
              </div>
            ) : null}
            <div className="pb-actions pb-desk-actions">
              <Button
                type="button"
                variant="outline"
                disabled={submitting || unsure || lines.length === 0}
                onClick={askReset}
              >
                {copy.submit.reset}
              </Button>
              <Button
                type="button"
                variant="success"
                disabled={submitting || lines.length === 0}
                onClick={onMake}
                data-testid="pb-make-bill"
              >
                <Check aria-hidden="true" />
                {submitting
                  ? copy.submit.busy
                  : unsure
                    ? copy.submit.checkAgain
                    : copy.submit.button}
              </Button>
            </div>
          </div>
        </aside>
      </Workspace>
      {lines.length > 0 ? (
        <div className="pb-bottom-bar" data-testid="pb-bottom-bar">
          <p className="pb-bottom-total">
            <span className="type-small">{copy.totals.total}</span>
            <strong data-testid="pb-bottom-total">{formatPaise(total)}</strong>
          </p>
          <Button
            type="button"
            variant="success"
            disabled={submitting}
            onClick={onMake}
            data-testid="pb-make-bill-bar"
          >
            {submitting ? copy.submit.busy : unsure ? copy.submit.checkAgain : copy.submit.button}
          </Button>
        </div>
      ) : null}
      {askClear ? (
        <ConfirmDialog
          title={copy.submit.confirmClear.title}
          confirmLabel={copy.submit.confirmClear.confirm}
          cancelLabel={copy.submit.confirmClear.cancel}
          destructive
          onConfirm={reset}
          onCancel={() => setAskClear(false)}
        >
          {copy.submit.confirmClear.body}
        </ConfirmDialog>
      ) : null}
      {askRegister ? (
        <CounterRegisterDialog
          lines={registerLines}
          initial={register}
          fromPrescription={rx !== undefined}
          onCancel={() => setAskRegister(false)}
          onSave={(entries) => {
            setRegister(entries);
            setAskRegister(false);
            void submit(entries);
          }}
        />
      ) : null}
    </div>
  );
}
