'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useBedChange as useDialogSave } from '@/components/ipd/bed-dialogs';
import {
  depositBody,
  depositFieldMap,
  DepositFields,
  isDepositProblem,
  NO_DEPOSIT,
  useDepositOptions,
} from '@/components/ipd/deposit-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { InputField } from '@/components/ui/field';
import { refusalOf, type FieldErrors, type Refusal } from '@/components/ui/field-errors';
import { KeyValues } from '@/components/ipd/ipd-ui';
import { Modal } from '@/components/ui/modal';
import { formatPaise, parseRupeesToPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { ipdGet } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors } from '@/lib/ipd/errors';
import type { AccountView, OrdersView, RefundSplit } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { newIdempotencyKey } from '@/lib/opd/client';
import { ABORTED_CODE, type PatientsApiError } from '@/lib/patients/client';
import { printDirect, printPaths } from '@/lib/print/direct-print';

/** The split is read once the amount stops changing (each read is a line of the activity log). */
const SPLIT_DELAY_MS = 500;

type Props = { onClose: () => void; onDone: () => void };

/** The boxes of a window: what stopped each one, and how its line goes away while it is put right. */
type Boxes = { errors: FieldErrors; clear: (...fields: string[]) => void };

/** A money window: one key while it is open, so a double click or a retry cannot post twice. */
function MoneyDialog({
  title,
  submitLabel,
  path,
  check,
  fieldsOf,
  onClose,
  onDone,
  wide,
  children,
}: Omit<Props, 'onDone'> & {
  wide?: boolean;
  onDone: (made?: { id: string }) => void;
  title: string;
  submitLabel: string;
  path: string;
  /** The body to send, or what is missing. */
  check: () => object | Refusal;
  /** Which box a refusal of the API is about. */
  fieldsOf: (refused: PatientsApiError) => FieldErrors;
  children: (boxes: Boxes) => ReactNode;
}) {
  const key = useRef(newIdempotencyKey());
  const change = useDialogSave(onDone, fieldsOf);
  const close = () => change.close(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = check();
    if ('fields' in body) {
      change.refuse(body);
      return;
    }
    void change.send(path, { ...body, idempotencyKey: key.current });
  }

  return (
    <Modal form wide={wide} title={title} onClose={close}>
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        {children(change.fields)}
        <div className="settings-actions ipd-dialog-foot">
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving ? staffCopy.ipd.admit.saving : submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** The name of a standing order that shares a word with what is being typed. */
function useOrderedLike(admissionId: string, typed: string): string | null {
  const [names, setNames] = useState<string[]>([]);
  const asked = useRef(false);
  const words = typed
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);
  const needed = words.length > 0;

  useEffect(() => {
    if (!needed || asked.current) return;
    asked.current = true;
    void ipdGet<OrdersView>(`admissions/${admissionId}/orders`).then((r) => {
      if (!r.ok) return;
      setNames(
        (r.data.orders ?? [])
          .filter((o) => o.status !== 'CANCELLED' && o.status !== 'NOT_DONE')
          .map((o) => o.name),
      );
    });
  }, [admissionId, needed]);

  return names.find((name) => words.some((w) => name.toLowerCase().includes(w))) ?? null;
}

export function AddChargeDialog({
  admissionId,
  account,
  ...props
}: Props & { admissionId: string; account: AccountView }) {
  const copy = staffCopy.ipd.money;
  const lines = staffCopy.ipd.fieldErrors;
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState('');
  const [date, setDate] = useState(account.today);
  const paise = parseRupeesToPaise(price);
  const count = /^\d{1,4}$/.test(quantity) ? Number(quantity) : 0;
  const ordered = useOrderedLike(admissionId, description);

  return (
    <MoneyDialog
      wide
      {...props}
      title={copy.addCharge}
      submitLabel={copy.addCharge}
      path={`admissions/${admissionId}/charges`}
      check={() =>
        refusalOf(
          !description.trim() && ['description', copy.needDescription, lines.description],
          count < 1 && ['quantity', copy.needQuantity, lines.quantity],
          !paise && ['price', copy.needAmount, price.trim() ? copy.needAmount : lines.price],
          !date && ['date', copy.needDate, lines.date],
        ) ?? { description, quantity: count, unitPricePaise: paise, date }
      }
      fieldsOf={(refused) =>
        ipdFieldErrors(refused, {
          description: ['description', lines.description],
          quantity: ['quantity', lines.quantity],
          unitPricePaise: ['price', lines.price],
          date: ['date', lines.date],
        })
      }
    >
      {({ errors, clear }) => (
        <>
          <InputField
            label={copy.description}
            required
            value={description}
            maxLength={120}
            error={errors.description}
            onChange={(e) => {
              clear('description');
              setDescription(e.target.value);
            }}
          />
          {/* it cannot be refused (the words are free text), so it is only said */}
          {ordered ? (
            <Alert tone="warning">
              {fill(staffCopy.ipd.orders.warnAddCharge, { name: ordered })}
            </Alert>
          ) : null}
          <div className="ipd-pair">
            <InputField
              label={copy.quantity}
              required
              inputMode="numeric"
              value={quantity}
              error={errors.quantity}
              onChange={(e) => {
                clear('quantity');
                setQuantity(e.target.value);
              }}
            />
            <InputField
              label={copy.price}
              required
              inputMode="decimal"
              value={price}
              error={errors.price}
              onChange={(e) => {
                clear('price');
                setPrice(e.target.value);
              }}
              hint={
                paise && count
                  ? copy.total.replace('{amount}', formatPaise(paise * count))
                  : undefined
              }
            />
            <DateTimePicker
              label={copy.date}
              value={date}
              min={account.admittedOn}
              max={account.today}
              error={errors.date}
              onChange={(value) => {
                clear('date');
                setDate(value);
              }}
            />
          </div>
        </>
      )}
    </MoneyDialog>
  );
}

export function DiscountDialog({ admissionId, ...props }: Props & { admissionId: string }) {
  const copy = staffCopy.ipd.money;
  const lines = staffCopy.ipd.fieldErrors;
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  return (
    <MoneyDialog
      {...props}
      title={copy.giveDiscount}
      submitLabel={copy.giveDiscount}
      path={`admissions/${admissionId}/discounts`}
      check={() => {
        const paise = parseRupeesToPaise(amount);
        return (
          refusalOf(
            !paise && ['amount', copy.needAmount, amount.trim() ? copy.needAmount : lines.amount],
            !reason.trim() && ['reason', copy.needReason, lines.reason],
          ) ?? { amountPaise: paise, reason }
        );
      }}
      fieldsOf={(refused) =>
        ipdFieldErrors(
          refused,
          { amountPaise: ['amount', lines.amount], reason: ['reason', lines.reason] },
          { DISCOUNT_ABOVE_CHARGES: ['amount', lines.overCharges] },
        )
      }
    >
      {({ errors, clear }) => (
        <>
          <div className="ipd-pair">
            <InputField
              label={copy.discountAmount}
              required
              inputMode="decimal"
              value={amount}
              error={errors.amount}
              onChange={(e) => {
                clear('amount');
                setAmount(e.target.value);
              }}
            />
          </div>
          <InputField
            label={copy.reason}
            required
            value={reason}
            maxLength={160}
            error={errors.reason}
            onChange={(e) => {
              clear('reason');
              setReason(e.target.value);
            }}
          />
        </>
      )}
    </MoneyDialog>
  );
}

/** Take a charge or a discount back, whole, with a reason. */
export function ReverseDialog({
  target,
  ...props
}: Props & {
  target: { path: string; title: string };
}) {
  const copy = staffCopy.ipd.money;
  const lines = staffCopy.ipd.fieldErrors;
  const [reason, setReason] = useState('');
  return (
    <MoneyDialog
      {...props}
      title={target.title}
      submitLabel={copy.reverse}
      path={target.path}
      check={() =>
        refusalOf(!reason.trim() && ['reason', copy.needReason, lines.reason]) ?? { reason }
      }
      fieldsOf={(refused) => ipdFieldErrors(refused, { reason: ['reason', lines.reason] })}
    >
      {({ errors, clear }) => (
        <>
          <p className="type-label">{copy.reverseText}</p>
          <InputField
            label={copy.reason}
            required
            value={reason}
            maxLength={160}
            error={errors.reason}
            onChange={(e) => {
              clear('reason');
              setReason(e.target.value);
            }}
          />
        </>
      )}
    </MoneyDialog>
  );
}

/** Take a deposit; its receipt goes to the print window as soon as it is saved. */
export function DepositDialog({ admissionId, onClose, onDone }: Props & { admissionId: string }) {
  const copy = staffCopy.ipd.deposit;
  const { options, failed } = useDepositOptions(true);
  const [draft, setDraft] = useState(NO_DEPOSIT);
  return (
    <MoneyDialog
      title={staffCopy.ipd.money.takeDeposit}
      submitLabel={copy.submit}
      path={`admissions/${admissionId}/deposits`}
      onClose={onClose}
      onDone={(made) => {
        if (made) void printDirect(printPaths.depositReceipt(made.id));
        onDone();
      }}
      check={() => {
        if (!options) return { message: copy.optionsFailed, fields: {} };
        const body = depositBody(draft, options);
        if (body === null) {
          return {
            message: staffCopy.ipd.money.needAmount,
            fields: { depositAmount: staffCopy.ipd.fieldErrors.amount },
          };
        }
        if (!isDepositProblem(body)) return body;
        // "Reference number is needed" says enough; the others explain more than their short line
        const line = body.field === 'depositReference' ? body.line : body.message;
        return { message: body.message, fields: { [body.field]: line } };
      }}
      fieldsOf={(refused) => ipdFieldErrors(refused, depositFieldMap())}
    >
      {({ errors, clear }) => (
        <>
          {failed ? <Alert tone="danger">{copy.optionsFailed}</Alert> : null}
          {options ? (
            <div className="ipd-pair-fields">
              <DepositFields
                options={options}
                draft={draft}
                onChange={setDraft}
                errors={errors}
                clear={clear}
              />
            </div>
          ) : failed ? null : (
            <p className="type-label">{staffCopy.kit.loading}</p>
          )}
        </>
      )}
    </MoneyDialog>
  );
}

/** Ask for part of the deposit back; another person approves it. */
export function RefundRequestDialog({
  admissionId,
  refundablePaise,
  ...props
}: Props & { admissionId: string; refundablePaise: number }) {
  const copy = staffCopy.ipd.money;
  const lines = staffCopy.ipd.fieldErrors;
  // everything that can still go back, in rupees, ready to change
  const [amount, setAmount] = useState((refundablePaise / 100).toFixed(2));
  const [reason, setReason] = useState('');
  return (
    <MoneyDialog
      {...props}
      title={copy.requestRefund}
      submitLabel={copy.requestRefund}
      path={`admissions/${admissionId}/refund-requests`}
      check={() => {
        const paise = parseRupeesToPaise(amount);
        const above = fill(copy.aboveRefundable, { amount: formatPaise(refundablePaise) });
        return (
          refusalOf(
            !paise && ['amount', copy.needAmount, amount.trim() ? copy.needAmount : lines.amount],
            Boolean(paise && paise > refundablePaise) && ['amount', above, above],
            !reason.trim() && ['reason', copy.needReason, lines.reason],
          ) ?? { amountPaise: paise, reason }
        );
      }}
      fieldsOf={(refused) =>
        ipdFieldErrors(
          refused,
          { amountPaise: ['amount', lines.amount], reason: ['reason', lines.reason] },
          { REFUND_ABOVE_REFUNDABLE: ['amount', lines.overRefundable] },
        )
      }
    >
      {({ errors, clear }) => (
        <>
          <p className="type-label">
            {fill(copy.canReturn, { amount: formatPaise(refundablePaise) })}
          </p>
          <div className="ipd-pair">
            <InputField
              label={copy.refundAmount}
              required
              inputMode="decimal"
              value={amount}
              error={errors.amount}
              onChange={(e) => {
                clear('amount');
                setAmount(e.target.value);
              }}
            />
          </div>
          <InputField
            label={copy.refundReason}
            required
            value={reason}
            maxLength={160}
            error={errors.reason}
            onChange={(e) => {
              clear('reason');
              setReason(e.target.value);
            }}
          />
          <p className="type-small text-muted-foreground">{copy.askNote}</p>
        </>
      )}
    </MoneyDialog>
  );
}

/**
 * A Super Admin or Admin refunds alone, in one step: the amount and the reason, then how it goes back (asked of
 * the server for that amount) with a reference for each mode that needs one. The key of the window makes a
 * second press pay nothing.
 */
export function RefundNowDialog({
  admissionId,
  maxPaise,
  waitingPaise,
  ...props
}: Props & { admissionId: string; maxPaise: number; waitingPaise: number }) {
  const copy = staffCopy.ipd.money;
  const approvals = staffCopy.ipd.approvals;
  const lines = staffCopy.ipd.fieldErrors;
  const [amount, setAmount] = useState((maxPaise / 100).toFixed(2));
  const [reason, setReason] = useState('');
  const [references, setReferences] = useState<Record<string, string>>({});
  const [split, setSplit] = useState<RefundSplit | null>(null);
  const [failed, setFailed] = useState<{ paise: number; message: string } | null>(null);
  const paise = parseRupeesToPaise(amount);
  const wanted = paise && paise <= maxPaise ? paise : null;
  // a split of another amount is never shown or sent
  const shown = split && split.amountPaise === wanted ? split : null;
  const splitError = failed && failed.paise === wanted ? failed.message : null;

  useEffect(() => {
    if (!wanted) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      const path = `admissions/${admissionId}/refund-now?amountPaise=${wanted}`;
      void ipdGet<RefundSplit>(path, stop.signal).then((result) => {
        if (result.ok) {
          setSplit(result.data);
          setFailed(null);
        } else if (result.code !== ABORTED_CODE) {
          setFailed({ paise: wanted, message: ipdErrorMessage(result) });
        }
      });
    }, SPLIT_DELAY_MS);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [admissionId, wanted]);

  return (
    <MoneyDialog
      {...props}
      title={copy.refundNow}
      submitLabel={copy.refundNowSubmit}
      path={`admissions/${admissionId}/refund-now`}
      check={() => {
        const above = fill(copy.aloneAbove, { amount: formatPaise(maxPaise) });
        const refusal = refusalOf(
          !paise && ['amount', copy.needAmount, amount.trim() ? copy.needAmount : lines.amount],
          Boolean(paise && paise > maxPaise) && ['amount', above, above],
          !reason.trim() && ['reason', copy.needReason, lines.reason],
          ...(shown?.lines ?? []).map(
            (l) =>
              l.requiresReference &&
              !(references[l.modeCode] ?? '').trim() &&
              ([
                `reference:${l.modeCode}`,
                fill(approvals.needReference, { mode: l.modeName }),
                lines.reference,
              ] as const),
          ),
        );
        if (refusal) return refusal;
        if (!shown) return { message: splitError ?? copy.splitWait, fields: {} };
        const sent = Object.fromEntries(
          shown.lines
            .filter((l) => l.requiresReference)
            .map((l) => [l.modeCode, references[l.modeCode]!]),
        );
        return {
          amountPaise: paise,
          reason,
          lines: shown.lines.map((l) => ({ modeCode: l.modeCode, amountPaise: l.amountPaise })),
          references: sent,
        };
      }}
      fieldsOf={(refused) =>
        ipdFieldErrors(
          refused,
          { amountPaise: ['amount', lines.amount], reason: ['reason', lines.reason] },
          {
            REFUND_ABOVE_REFUNDABLE: ['amount', lines.overRefundable],
            REFUND_ABOVE_ALONE_LIMIT: [
              'amount',
              staffCopy.ipd.errors.conflicts.REFUND_ABOVE_ALONE_LIMIT!,
            ],
          },
        )
      }
    >
      {({ errors, clear }) => (
        <>
          <p className="type-label">{fill(copy.aloneUpTo, { amount: formatPaise(maxPaise) })}</p>
          {waitingPaise > 0 ? (
            <p className="type-small text-muted-foreground">
              {fill(copy.waitingHolds, { amount: formatPaise(waitingPaise) })}
            </p>
          ) : null}
          <div className="ipd-pair">
            <InputField
              label={copy.refundAmount}
              required
              inputMode="decimal"
              value={amount}
              error={errors.amount}
              onChange={(e) => {
                clear('amount');
                setAmount(e.target.value);
              }}
            />
          </div>
          <InputField
            label={copy.refundReason}
            required
            value={reason}
            maxLength={160}
            error={errors.reason}
            onChange={(e) => {
              clear('reason');
              setReason(e.target.value);
            }}
          />
          {splitError ? <Alert tone="danger">{splitError}</Alert> : null}
          {shown ? (
            <>
              <p className="type-small text-muted-foreground">{approvals.goesBack}</p>
              <KeyValues rows={shown.lines.map((l) => [l.modeName, formatPaise(l.amountPaise)])} />
              {shown.lines
                .filter((l) => l.requiresReference)
                .map((l) => (
                  <InputField
                    key={l.modeCode}
                    label={fill(approvals.reference, { mode: l.modeName })}
                    value={references[l.modeCode] ?? ''}
                    maxLength={64}
                    error={errors[`reference:${l.modeCode}`]}
                    onChange={(e) => {
                      clear(`reference:${l.modeCode}`);
                      setReferences((r) => ({ ...r, [l.modeCode]: e.target.value }));
                    }}
                  />
                ))}
            </>
          ) : null}
          <p className="type-small text-muted-foreground">{copy.refundNowNote}</p>
        </>
      )}
    </MoneyDialog>
  );
}
