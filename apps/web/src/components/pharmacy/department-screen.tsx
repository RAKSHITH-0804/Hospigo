'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { InputField } from '@/components/ui/field';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { billingGet } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import type { DepartmentSummary } from '@/lib/pharmacy/shifts-types';

const copy = staffCopy.pharmacy.billing.shifts.department;

/** The Department supply tab: what was given to each hospital department (patients pay), per department and medicine. */
export function DepartmentScreen({ initial }: { initial: DepartmentSummary | null }) {
  const [data, setData] = useState<DepartmentSummary | null>(initial);
  const [error, setError] = useState<string | null>(initial ? null : copy.loadError);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const res = await billingGet<DepartmentSummary>(
        'sales/department-summary',
        { from: from || undefined, to: to || undefined },
        signal,
      );
      if (signal?.aborted) return;
      if (!res.ok) {
        setError(billingErrorMessage(res));
        return;
      }
      setError(null);
      setData(res.data);
    },
    [from, to],
  );
  useEffect(() => {
    if (from === '' && to === '' && initial) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, from, to, initial]);

  return (
    <section className="section-stack" aria-labelledby="pb-dept-title" data-testid="pb-department">
      <div>
        <h2 id="pb-dept-title" className="type-section-title">
          {copy.title}
        </h2>
        <p className="type-small text-muted-foreground">{copy.hint}</p>
      </div>
      <div className="pb-filters">
        <InputField
          label={copy.from}
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <InputField
          label={copy.to}
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {data && data.departments.length === 0 ? (
        <p className="type-small text-muted-foreground">{copy.empty}</p>
      ) : null}
      <div className="grid gap-[var(--sp-3)] [grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr))]">
        {(data?.departments ?? []).map((d) => (
          <article key={d.department} className="pb-panel" data-testid="pb-department-card">
            <h3 className="type-label">{d.department}</h3>
            <dl className="pb-sum">
              <div>
                <dt>{copy.bills}</dt>
                <dd>{d.bills}</dd>
              </div>
              <div>
                <dt>{copy.units}</dt>
                <dd>{d.units}</dd>
              </div>
              <div className="pb-grand">
                <dt>{copy.total}</dt>
                <dd>{formatPaise(d.totalPaise)}</dd>
              </div>
            </dl>
            <p className="type-small text-muted-foreground">{copy.medicines}</p>
            <ul className="pb-facts-list">
              {d.medicines.map((m) => (
                <li key={m.medicineId}>
                  {copy.medicineLine
                    .replace('{name}', m.medicineName)
                    .replace('{units}', String(m.units))}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
