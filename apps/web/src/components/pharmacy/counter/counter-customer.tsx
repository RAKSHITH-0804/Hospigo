'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { SearchBox } from '@/components/ui/search-box';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { billingGet } from '@/lib/pharmacy/billing-api';
import type { CounterCustomer } from '@/lib/pharmacy/counter-types';

const copy = staffCopy.pharmacy.billing.counter.customer;
const extras = staffCopy.pharmacy.billing.counter.extras;

export type CustomerState = {
  walkInName: string;
  walkInPhone: string;
  picked: CounterCustomer | null;
  doctor: string;
  coupon: string;
  billDiscount: string;
  billDiscountReason: string;
  departmentOn: boolean;
  departmentName: string;
};

export const EMPTY_CUSTOMER: CustomerState = {
  walkInName: '',
  walkInPhone: '',
  picked: null,
  doctor: '',
  coupon: '',
  billDiscount: '',
  billDiscountReason: '',
  departmentOn: false,
  departmentName: '',
};

/** The customer box (walk-in or a saved customer), the doctor, a coupon, a bill discount and the department switch. */
export function CounterCustomerBox({
  value,
  onChange,
  canPickCustomer,
  canCoupon,
  canBillDiscount,
  canDepartment,
  fromPrescription,
}: {
  value: CustomerState;
  onChange: (next: CustomerState) => void;
  canPickCustomer: boolean;
  canCoupon: boolean;
  canBillDiscount: boolean;
  canDepartment: boolean;
  /** The patient and doctor come from a prescription: shown, not typed. */
  fromPrescription?: boolean;
}) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<CounterCustomer[] | null>(null);
  const set = (p: Partial<CustomerState>) => onChange({ ...value, ...p });

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setFound(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void billingGet<{ items: CounterCustomer[] }>(
        'customers',
        { q: term },
        controller.signal,
      ).then((res) => {
        if (!controller.signal.aborted) setFound(res.ok ? res.data.items : []);
      });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  return (
    <section className="pb-panel" aria-labelledby="pb-customer-title">
      <h2 id="pb-customer-title" className="type-section-title">
        {copy.title}
      </h2>
      {value.picked ? (
        <div className="pb-picked" data-testid="pb-customer-picked">
          <span className="font-medium">{value.picked.name}</span>
          <Badge variant="neutral">
            {copy.types[value.picked.customerType] ?? value.picked.customerType}
          </Badge>
          <Badge variant={value.picked.creditAllowed ? 'navy' : 'neutral'}>
            {value.picked.creditAllowed
              ? value.picked.creditLimitPaise !== null
                ? `${copy.creditAllowed}, ${copy.creditLimit.replace('{limit}', formatPaise(value.picked.creditLimitPaise))}`
                : copy.creditAllowed
              : copy.creditNo}
          </Badge>
          <Button type="button" variant="outline" size="sm" onClick={() => set({ picked: null })}>
            {copy.clear}
          </Button>
        </div>
      ) : (
        <>
          <div className="pb-fields">
            <InputField
              label={copy.walkIn}
              value={value.walkInName}
              maxLength={120}
              disabled={fromPrescription}
              onChange={(e) => set({ walkInName: e.target.value })}
            />
            <InputField
              label={copy.phone}
              inputMode="tel"
              value={value.walkInPhone}
              maxLength={20}
              onChange={(e) => set({ walkInPhone: e.target.value })}
            />
          </div>
          {canPickCustomer ? (
            <div className="pb-find">
              <SearchBox
                label={copy.pick}
                placeholder={copy.pickPlaceholder}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                data-testid="pb-customer-search"
              />
              {found ? (
                <ul className="pb-results" aria-label={copy.pick}>
                  {found.length === 0 ? (
                    <li className="pb-result-note type-small text-muted-foreground">{copy.none}</li>
                  ) : null}
                  {found.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="pb-result"
                        data-testid="pb-customer-result"
                        onClick={() => {
                          set({ picked: c });
                          setQ('');
                          setFound(null);
                        }}
                      >
                        <span className="pb-result-name">{c.name}</span>
                        <span className="pb-result-meta type-small">
                          {copy.types[c.customerType] ?? c.customerType}
                          {c.phone ? ` · ${c.phone}` : ''}
                        </span>
                        <span className="pb-result-badges">
                          {c.creditAllowed ? (
                            <Badge variant="navy">{copy.creditAllowed}</Badge>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </>
      )}
      <div className="pb-fields">
        <InputField
          label={copy.doctor}
          value={value.doctor}
          maxLength={120}
          disabled={fromPrescription}
          onChange={(e) => set({ doctor: e.target.value })}
        />
        {canCoupon ? (
          <InputField
            label={extras.coupon}
            value={value.coupon}
            maxLength={30}
            onChange={(e) => set({ coupon: e.target.value })}
          />
        ) : null}
        {canBillDiscount ? (
          <>
            <InputField
              label={extras.billDiscount}
              inputMode="decimal"
              value={value.billDiscount}
              onChange={(e) => set({ billDiscount: e.target.value })}
            />
            {value.billDiscount.trim() !== '' ? (
              <InputField
                label={extras.billDiscountReason}
                value={value.billDiscountReason}
                maxLength={200}
                onChange={(e) => set({ billDiscountReason: e.target.value })}
              />
            ) : null}
          </>
        ) : null}
      </div>
      {canDepartment ? (
        <div className="pb-dept">
          <label className="kit-choice">
            <input
              type="checkbox"
              checked={value.departmentOn}
              onChange={(e) => set({ departmentOn: e.target.checked })}
            />
            <span className="kit-choice-text">
              <span>{extras.department}</span>
              <span className="kit-choice-hint">{extras.departmentHint}</span>
            </span>
          </label>
          {value.departmentOn ? (
            <InputField
              label={extras.departmentName}
              value={value.departmentName}
              maxLength={80}
              onChange={(e) => set({ departmentName: e.target.value })}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
