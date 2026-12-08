'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { CheckField, FormGrid } from '@/components/ui/form-blocks';
import { SearchBox } from '@/components/ui/search-box';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { billingGet } from '@/lib/pharmacy/billing-api';
import type { CounterCustomer } from '@/lib/pharmacy/counter-types';

const copy = staffCopy.pharmacy.billing.counter.customer;
const extras = staffCopy.pharmacy.billing.counter.extras;
const CREDIT_TYPES = ['STAFF', 'IPD'];

/** Who the bill is for: a walk-in (a name and phone), a saved customer, or staff / an IPD patient (the ones who may buy on credit). */
export type CustomerMode = 'walkin' | 'saved' | 'staff';

export type CustomerState = {
  mode: CustomerMode;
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
  mode: 'walkin',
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
        if (controller.signal.aborted) return;
        const all = res.ok ? res.data.items : [];
        // "Staff or IPD" lists the people who may buy on credit; "Saved customer" lists the others
        setFound(
          all.filter((c) =>
            value.mode === 'staff'
              ? CREDIT_TYPES.includes(c.customerType)
              : !CREDIT_TYPES.includes(c.customerType),
          ),
        );
      });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, value.mode]);

  return (
    <section className="pb-panel" aria-labelledby="pb-customer-title">
      <h2 id="pb-customer-title" className="type-section-title">
        {copy.title}
      </h2>
      {canPickCustomer ? (
        <FilterTabs
          label={copy.modeLabel}
          items={[
            { value: 'walkin', label: copy.modes.walkin },
            { value: 'saved', label: copy.modes.saved },
            { value: 'staff', label: copy.modes.staff },
          ]}
          value={value.mode}
          onChange={(mode) => {
            setQ('');
            setFound(null);
            set({ mode: mode as CustomerMode, picked: null });
          }}
        />
      ) : null}
      {value.mode !== 'walkin' && value.picked ? (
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
      ) : value.mode === 'walkin' || !canPickCustomer ? (
        <FormGrid minColumn="12rem">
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
        </FormGrid>
      ) : (
        <div className="pb-find">
          <SearchBox
            label={value.mode === 'staff' ? copy.pickStaff : copy.pick}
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
                      {c.creditAllowed ? <Badge variant="navy">{copy.creditAllowed}</Badge> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
      <FormGrid minColumn="12rem">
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
      </FormGrid>
      {canDepartment ? (
        <div className="pb-dept">
          <CheckField label={extras.department} help={extras.departmentHint}>
            <input
              type="checkbox"
              aria-label={extras.department}
              checked={value.departmentOn}
              onChange={(e) => set({ departmentOn: e.target.checked })}
            />
          </CheckField>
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
