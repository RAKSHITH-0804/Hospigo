'use client';

import { Pill, Trash2 } from 'lucide-react';
import { CounterBatchPicker } from '@/components/pharmacy/counter/counter-batch-picker';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField, SelectField } from '@/components/ui/field';
import { EmptyState } from '@/components/states/empty-state';
import { formatPaise } from '@/config/money';
import { formatDate } from '@/lib/format-datetime';
import { staffCopy } from '@/config/staff-copy';
import { gstText, unitText, type UnitLevel } from '@/lib/pharmacy/billing-format';
import { quantityOf, unitChoices } from '@/lib/pharmacy/counter-basket';
import type { BasketLine, QuoteLine } from '@/lib/pharmacy/counter-types';

const copy = staffCopy.pharmacy.billing.counter.basket;
const units = staffCopy.pharmacy.billing.units;

const unitWord = (u: UnitLevel) => units[u];

/** The basket: one row per line (cards on a phone). The numbers shown are the API's quote; nothing is worked out here. */
export function CounterBasket({
  lines,
  quoteByKey,
  shortByKey = {},
  problems,
  canPrice,
  canDiscount,
  onChange,
}: {
  lines: BasketLine[];
  quoteByKey: Record<string, QuoteLine | undefined>;
  /** Units of a line that go out as stock not yet entered (the amber notice). */
  shortByKey?: Record<string, { entered: number; short: number } | undefined>;
  problems: Record<string, string | undefined>;
  canPrice: boolean;
  canDiscount: boolean;
  onChange: (lines: BasketLine[]) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const patch = (key: string, p: Partial<BasketLine>) =>
    onChange(lines.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const toggle = (key: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  if (lines.length === 0) {
    return (
      <div data-testid="pb-basket-empty">
        <EmptyState compact icon={<Pill />} title={copy.empty} />
      </div>
    );
  }

  return (
    <div className="pb-basket" data-testid="pb-basket">
      <div className="pb-lines-head" aria-hidden="true">
        <span>{copy.medicine}</span>
        <span>{copy.unit}</span>
        <span>{copy.quantity}</span>
        <span className="pb-num">{copy.rate}</span>
        <span className="pb-num">{copy.gst}</span>
        <span className="pb-num">{copy.amount}</span>
        <span />
      </div>
      <ul className="pb-lines">
        {lines.map((l) => {
          const q = quoteByKey[l.key];
          const choices = unitChoices(l.medicine);
          const qtyBad = quantityOf(l.quantity) === null;
          const problem = problems[l.key];
          const extras = open.has(l.key);
          const priceUnitWord = unitWord(l.unit);
          return (
            <li
              key={l.key}
              className="pb-line-wrap"
              data-testid="pb-line"
              data-medicine={l.medicine.code}
            >
              <div className="pb-line">
                <div className="pb-line-name">
                  <span className="font-medium">{l.medicine.name}</span>
                  <span className="type-small text-muted-foreground">
                    {q
                      ? `${copy.batch} ${q.batchNumber} · ${copy.expires.replace('{date}', formatDate(q.expiryDate))}`
                      : l.medicine.code}
                  </span>
                  {l.prescribedText ? (
                    <span
                      className="type-small text-muted-foreground"
                      data-testid="pb-line-prescribed"
                    >
                      {copy.prescribedLine.replace('{text}', l.prescribedText)}
                    </span>
                  ) : null}
                  <span className="pb-line-badges">
                    {q?.nearExpiry ? <Badge variant="navy">{copy.nearExpiry}</Badge> : null}
                    {q?.priceChanged ? <Badge variant="info">{copy.priceChanged}</Badge> : null}
                    {q?.needsRegister ? <Badge variant="navy">{copy.needsRegister}</Badge> : null}
                  </span>
                </div>
                <SelectField
                  label={copy.unit}
                  aria-label={`${copy.unit} ${l.medicine.name}`}
                  value={l.unit}
                  onChange={(e) => patch(l.key, { unit: e.target.value as UnitLevel })}
                >
                  {choices.map((u) => (
                    <option key={u} value={u}>
                      {unitWord(u)}
                    </option>
                  ))}
                </SelectField>
                <InputField
                  label={copy.quantity}
                  aria-label={`${copy.quantity} ${l.medicine.name}`}
                  inputMode="numeric"
                  value={l.quantity}
                  maxLength={6}
                  error={qtyBad ? copy.fixQuantity : undefined}
                  data-testid="pb-qty"
                  onChange={(e) => patch(l.key, { quantity: e.target.value })}
                />
                <span className="pb-num" data-label={copy.rate}>
                  {q ? formatPaise(q.unitRatePaise) : ''}
                </span>
                <span className="pb-num" data-label={copy.gst}>
                  {q && q.gstRateBp !== null ? gstText(q.gstRateBp) : ''}
                </span>
                <span
                  className="pb-num font-medium"
                  data-label={copy.amount}
                  data-testid="pb-line-total"
                >
                  {q ? formatPaise(q.lineTotalPaise) : ''}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={copy.remove.replace('{name}', l.medicine.name)}
                  onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
              {shortByKey[l.key] ? (
                <div className="pb-line-notice" role="status" data-testid="pb-not-entered">
                  <p className="type-small">
                    {copy.notEntered
                      .replace('{entered}', unitText('LOOSE', shortByKey[l.key]!.entered))
                      .replace('{short}', unitText('LOOSE', shortByKey[l.key]!.short))}
                  </p>
                  <p className="type-small">
                    {copy.notEnteredBill.replace('{short}', String(shortByKey[l.key]!.short))}
                  </p>
                </div>
              ) : null}
              {problem ? (
                <p
                  role="alert"
                  className="type-small text-destructive"
                  data-testid="pb-line-problem"
                >
                  {problem}
                </p>
              ) : null}
              <CounterBatchPicker
                medicineId={l.medicine.id}
                medicineName={l.medicine.name}
                value={l.batchId ?? ''}
                onChange={(batchId) =>
                  patch(l.key, { batchId: batchId === '' ? undefined : batchId })
                }
              />
              {canPrice || canDiscount ? (
                <div className="pb-line-more">
                  <button
                    type="button"
                    className="type-small text-primary underline-offset-4 hover:underline"
                    aria-expanded={extras}
                    onClick={() => toggle(l.key)}
                  >
                    {extras ? copy.less : copy.more}
                  </button>
                  {extras ? (
                    <div className="pb-line-extras">
                      {canPrice ? (
                        <>
                          <InputField
                            label={copy.priceLabel.replace('{unit}', priceUnitWord)}
                            inputMode="decimal"
                            value={l.priceText}
                            onChange={(e) => patch(l.key, { priceText: e.target.value })}
                          />
                          {l.priceText.trim() !== '' ? (
                            <InputField
                              label={copy.priceReason}
                              value={l.priceReason}
                              maxLength={200}
                              onChange={(e) => patch(l.key, { priceReason: e.target.value })}
                            />
                          ) : null}
                        </>
                      ) : null}
                      {canDiscount ? (
                        <>
                          <InputField
                            label={copy.discountLabel}
                            inputMode="decimal"
                            value={l.discountText}
                            onChange={(e) => patch(l.key, { discountText: e.target.value })}
                          />
                          {l.discountText.trim() !== '' ? (
                            <InputField
                              label={copy.discountReason}
                              value={l.discountReason}
                              maxLength={200}
                              onChange={(e) => patch(l.key, { discountReason: e.target.value })}
                            />
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
