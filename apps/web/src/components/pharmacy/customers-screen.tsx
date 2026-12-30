'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { NewIcon, PageActions } from '@/components/pharmacy/page-actions';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { patientsApi } from '@/lib/patients/client';
import type { PatientListResponse } from '@/lib/patients/types';
import { billingGet, billingSend } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { inputOfPaise, paiseOfInput, unitText } from '@/lib/pharmacy/billing-format';
import type { Paged } from '@/lib/pharmacy/billing-types';
import type {
  CustomerRow,
  CustomerType,
  CustomerView,
  PurchasesAnswer,
} from '@/lib/pharmacy/credit-types';

const copy = staffCopy.pharmacy.billing.credit.customers;
const paging = staffCopy.pagination;
const status = staffCopy.pharmacy.billing.paymentStatus;

const TYPE_VARIANT: Record<string, BadgeVariant> = {
  STAFF: 'navy',
  IPD: 'info',
  OPD_PATIENT: 'info',
  WALK_IN: 'neutral',
};

/** The Customers tab: list, add, edit (credit allowed and limit), and the purchases of one customer. */
export function CustomersScreen({
  initial,
  canWrite,
  canSetCredit,
}: {
  initial: Paged<CustomerRow> | null;
  canWrite: boolean;
  /** pharmacy.customers.write: only these people mark credit and a limit */
  canSetCredit: boolean;
}) {
  const [data, setData] = useState<Paged<CustomerRow> | null>(initial);
  const [error, setError] = useState<string | null>(initial ? null : copy.loadError);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [creditOnly, setCreditOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<CustomerRow | 'new' | null>(null);
  const [history, setHistory] = useState<CustomerRow | null>(null);
  const first = useRef(true);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const res = await billingGet<Paged<CustomerRow>>(
        'customers',
        {
          q: q.trim() || undefined,
          type: type || undefined,
          credit: creditOnly ? 'yes' : undefined,
          page,
        },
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
    [q, type, creditOnly, page],
  );
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (initial) return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => void load(controller.signal), q ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, initial, q]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const columns: DataTableColumn<CustomerRow>[] = [
    {
      id: 'name',
      header: copy.columns.name,
      cell: (r) => (
        <button
          type="button"
          className="ui-name-link"
          onClick={() => setHistory(r)}
          data-testid="pb-customer-open"
        >
          {r.name}
        </button>
      ),
    },
    {
      id: 'type',
      header: copy.columns.type,
      cell: (r) => (
        <Badge variant={TYPE_VARIANT[r.customerType] ?? 'neutral'}>
          {copy.types[r.customerType]}
        </Badge>
      ),
    },
    { id: 'phone', header: copy.columns.phone, hideOnPhone: true, cell: (r) => r.phone ?? '' },
    {
      id: 'credit',
      header: copy.columns.credit,
      cell: (r) =>
        r.creditAllowed ? (
          <span>
            {copy.creditYes}
            <span className="type-small block text-muted-foreground">
              {r.creditLimitPaise === null
                ? copy.creditDefault
                : copy.creditLimit.replace('{limit}', formatPaise(r.creditLimitPaise))}
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground">{copy.creditNo}</span>
        ),
    },
    {
      id: 'status',
      header: copy.columns.status,
      hideOnPhone: true,
      cell: (r) => (
        <Badge variant={r.active ? 'success' : 'neutral'}>
          {r.active ? copy.active : copy.off}
        </Badge>
      ),
    },
    ...(canWrite
      ? [
          {
            id: 'edit',
            header: '',
            cell: (r: CustomerRow) => (
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(r)}>
                {copy.edit}
              </Button>
            ),
          } satisfies DataTableColumn<CustomerRow>,
        ]
      : []),
  ];

  return (
    <section
      className="ph-panel-body"
      aria-labelledby="pb-customers-title"
      data-testid="pb-customers"
    >
      {canWrite ? (
        <PageActions>
          <Button type="button" onClick={() => setEditing('new')} data-testid="pb-customer-add">
            <NewIcon />
            {copy.add}
          </Button>
        </PageActions>
      ) : null}
      <div className="ui-panel-head" title={copy.hint}>
        <CardHeading id="pb-customers-title" className="ui-panel-title">
          {copy.title}
        </CardHeading>
        <p className="sr-only">{copy.hint}</p>
        <div className="ph-tools">
          <SearchBox
            label={copy.search}
            placeholder={copy.search}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
          <div className="ph-type">
            <SelectField
              label={copy.typeLabel}
              hideLabel
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{copy.typeAll}</option>
              {(['STAFF', 'IPD', 'OPD_PATIENT', 'WALK_IN'] as const).map((t) => (
                <option key={t} value={t}>
                  {copy.types[t]}
                </option>
              ))}
            </SelectField>
          </div>
          <label className="kit-choice">
            <input
              type="checkbox"
              checked={creditOnly}
              onChange={(e) => {
                setCreditOnly(e.target.checked);
                setPage(1);
              }}
            />
            <span className="kit-choice-text">
              <span>{copy.creditOnly}</span>
            </span>
          </label>
        </div>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {data && data.items.length === 0 ? (
        <p className="type-small text-muted-foreground">{copy.empty}</p>
      ) : data ? (
        <DataTable columns={columns} rows={data.items} ariaLabel={copy.title} stackOnPhone />
      ) : null}
      <Pagination
        page={page}
        totalPages={totalPages}
        total={data?.total ?? 0}
        previousLabel={paging.previous}
        nextLabel={paging.next}
        pageOfLabel={paging.pageOf}
        totalLabel={paging.total}
        onPrevious={() => setPage((p) => Math.max(1, p - 1))}
        onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
      />
      {editing ? (
        <CustomerForm
          customer={editing === 'new' ? null : editing}
          canSetCredit={canSetCredit}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
      {history ? <PurchasesModal customer={history} onClose={() => setHistory(null)} /> : null}
    </section>
  );
}

type Pick = { id: string; name: string; detail?: string };

function CustomerForm({
  customer,
  canSetCredit,
  onClose,
  onSaved,
}: {
  customer: CustomerRow | null;
  canSetCredit: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const f = copy.form;
  const adding = customer === null;
  const [type, setType] = useState<CustomerType>(customer?.customerType ?? 'WALK_IN');
  const [name, setName] = useState(customer?.name ?? '');
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [ipdRef, setIpdRef] = useState('');
  const [find, setFind] = useState('');
  const [found, setFound] = useState<Pick[] | null>(null);
  const [picked, setPicked] = useState<Pick | null>(null);
  const [credit, setCredit] = useState(customer?.creditAllowed ?? false);
  const [limit, setLimit] = useState(
    customer?.creditLimitPaise == null ? '' : inputOfPaise(customer.creditLimitPaise),
  );
  const [active, setActive] = useState(customer?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<string | null>(null);

  useEffect(() => {
    const term = find.trim();
    if (term.length < 2 || (type !== 'OPD_PATIENT' && type !== 'STAFF')) {
      setFound(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (type === 'OPD_PATIENT') {
        void patientsApi<PatientListResponse>(`/api/staff/patients?q=${encodeURIComponent(term)}`, {
          method: 'GET',
          signal: controller.signal,
        }).then((r) => {
          if (!controller.signal.aborted)
            setFound(r.ok ? r.data.items.map((p) => ({ id: p.id, name: p.name })) : []);
        });
      } else {
        void billingGet<{ items: Array<{ id: string; name: string; code: string }> }>(
          'customers/staff-search',
          { q: term },
          controller.signal,
        ).then((r) => {
          if (!controller.signal.aborted)
            setFound(
              r.ok ? r.data.items.map((p) => ({ id: p.id, name: p.name, detail: p.code })) : [],
            );
        });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [find, type]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setField(null);
    const limitPaise = limit.trim() === '' ? null : paiseOfInput(limit);
    if (limit.trim() !== '' && limitPaise === null) {
      setError(staffCopy.pharmacy.billing.errors.reasons.MONEY_INVALID ?? '');
      setField('creditLimitPaise');
      return;
    }
    if (adding && (type === 'OPD_PATIENT' || type === 'STAFF') && !picked) {
      setError(f.pickFirst);
      return;
    }
    setBusy(true);
    const credits = canSetCredit
      ? { creditAllowed: credit, creditLimitPaise: credit ? limitPaise : null }
      : {};
    const res = adding
      ? await billingSend('POST', 'customers', {
          customerType: type,
          name: picked?.name ?? name,
          phone: phone.trim() === '' ? null : phone.trim(),
          ...(type === 'OPD_PATIENT' ? { patientId: picked!.id } : {}),
          ...(type === 'STAFF' ? { staffUserId: picked!.id } : {}),
          ...(type === 'IPD' ? { ipdRef } : {}),
          ...credits,
        })
      : await billingSend('PATCH', `customers/${customer.id}`, {
          name,
          phone: phone.trim() === '' ? null : phone.trim(),
          ...(customer.customerType === 'IPD' && ipdRef.trim() !== '' ? { ipdRef } : {}),
          ...credits,
          active,
        });
    setBusy(false);
    if (!res.ok) {
      setError(billingErrorMessage(res));
      setField(res.field ?? null);
      return;
    }
    onSaved();
  }

  const typeFixed = !adding;
  return (
    <Modal
      title={adding ? f.addTitle : f.editTitle.replace('{name}', customer.name)}
      onClose={onClose}
      form
    >
      <form onSubmit={submit} className="ph-dialog-grid" data-testid="pb-customer-form">
        <SelectField
          label={f.type}
          value={type}
          disabled={typeFixed}
          onChange={(e) => {
            setType(e.target.value as CustomerType);
            setPicked(null);
            setFound(null);
            setFind('');
          }}
        >
          {(['WALK_IN', 'IPD', 'OPD_PATIENT', 'STAFF'] as const).map((t) => (
            <option key={t} value={t}>
              {copy.types[t]}
            </option>
          ))}
        </SelectField>
        {adding && (type === 'OPD_PATIENT' || type === 'STAFF') ? (
          <div className="pb-find ph-span">
            <SearchBox
              label={type === 'STAFF' ? f.findStaff : f.findPatient}
              placeholder={type === 'STAFF' ? f.findStaff : f.findPatient}
              value={find}
              onChange={(e) => setFind(e.target.value)}
              data-testid="pb-customer-find"
            />
            {picked ? (
              <p className="type-small">{f.chosen.replace('{name}', picked.name)}</p>
            ) : null}
            {found ? (
              <ul className="pb-results" aria-label={f.findPatient}>
                {found.length === 0 ? (
                  <li className="pb-result-note type-small text-muted-foreground">
                    {f.nothingFound}
                  </li>
                ) : null}
                {found.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="pb-result"
                      onClick={() => {
                        setPicked(p);
                        setName(p.name);
                        setFound(null);
                        setFind('');
                      }}
                    >
                      <span className="pb-result-name">{p.name}</span>
                      {p.detail ? <span className="pb-result-meta">{p.detail}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : (
          <InputField
            label={f.name}
            value={name}
            maxLength={120}
            required
            onChange={(e) => setName(e.target.value)}
            error={field === 'name' ? (error ?? undefined) : undefined}
          />
        )}
        <InputField
          label={f.phone}
          inputMode="tel"
          value={phone}
          maxLength={20}
          onChange={(e) => setPhone(e.target.value)}
          error={field === 'phone' ? (error ?? undefined) : undefined}
        />
        {type === 'IPD' ? (
          <InputField
            label={f.ipdRef}
            value={ipdRef}
            maxLength={60}
            onChange={(e) => setIpdRef(e.target.value)}
            error={field === 'ipdRef' ? (error ?? undefined) : undefined}
          />
        ) : null}
        {canSetCredit && (type === 'STAFF' || type === 'IPD') ? (
          <>
            <label className="kit-choice ph-span">
              <input
                type="checkbox"
                checked={credit}
                onChange={(e) => setCredit(e.target.checked)}
                data-testid="pb-customer-credit"
              />
              <span className="kit-choice-text">
                <span>{f.creditAllowed}</span>
                <span className="kit-choice-hint">{f.creditAllowedHint}</span>
              </span>
            </label>
            {credit ? (
              <InputField
                label={f.creditLimit}
                hint={f.creditLimitHint}
                inputMode="decimal"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                data-testid="pb-customer-limit"
                error={field === 'creditLimitPaise' ? (error ?? undefined) : undefined}
              />
            ) : null}
          </>
        ) : null}
        {!adding ? (
          <label className="kit-choice">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span className="kit-choice-text">
              <span>{f.active}</span>
            </span>
          </label>
        ) : null}
        {error && (!field || !['name', 'phone', 'ipdRef', 'creditLimitPaise'].includes(field)) ? (
          <div className="ph-span">
            <Alert tone="danger">{error}</Alert>
          </div>
        ) : null}
        <div className="ph-dialog-foot ph-span">
          <Button type="button" variant="outline" onClick={onClose}>
            {f.cancel}
          </Button>
          <Button type="submit" disabled={busy} data-testid="pb-customer-save">
            {f.save}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function PurchasesModal({ customer, onClose }: { customer: CustomerRow; onClose: () => void }) {
  const [data, setData] = useState<PurchasesAnswer | null>(null);
  const [owes, setOwes] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void billingGet<PurchasesAnswer>(
      `customers/${customer.id}/purchases`,
      { page },
      controller.signal,
    ).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) setError(billingErrorMessage(res));
      else setData(res.data);
    });
    void billingGet<CustomerView>(`customers/${customer.id}`, undefined, controller.signal).then(
      (res) => {
        if (!controller.signal.aborted && res.ok) setOwes(res.data.outstandingPaise);
      },
    );
    return () => controller.abort();
  }, [customer.id, page]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <Modal
      wide
      title={copy.historyTitle.replace('{name}', customer.name)}
      onClose={onClose}
      form
      footer={
        <Button type="button" variant="outline" onClick={onClose}>
          {copy.close}
        </Button>
      }
    >
      <div className="section-stack" data-testid="pb-purchases">
        {owes !== null && owes > 0 ? (
          <Alert tone="info">{copy.owes.replace('{amount}', formatPaise(owes))}</Alert>
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {data && data.items.length === 0 ? (
          <p className="type-small text-muted-foreground">{copy.historyEmpty}</p>
        ) : null}
        {data && data.items.length > 0 ? (
          <DataTable
            ariaLabel={copy.history}
            stackOnPhone
            rows={data.items}
            columns={[
              { id: 'bill', header: copy.historyBill, cell: (r) => r.saleNumber },
              { id: 'date', header: copy.historyDate, cell: (r) => formatDateAndTime(r.createdAt) },
              {
                id: 'items',
                header: copy.historyItems,
                hideOnPhone: true,
                cell: (r) =>
                  r.lines
                    .map((l) => `${l.medicineName} (${unitText(l.unit, l.quantity)})`)
                    .join(', '),
              },
              {
                id: 'total',
                align: 'end',
                header: copy.historyTotal,
                cell: (r) => formatPaise(r.totalPaise),
              },
              {
                id: 'status',
                header: copy.historyStatus,
                cell: (r) => (
                  <Badge
                    variant={
                      r.paymentStatus === 'PAID'
                        ? 'success'
                        : r.paymentStatus === 'PART_PAID'
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {status[r.paymentStatus] ?? r.paymentStatus}
                  </Badge>
                ),
              },
            ]}
          />
        ) : null}
        <Pagination
          page={page}
          totalPages={pages}
          total={data?.total ?? 0}
          previousLabel={paging.previous}
          nextLabel={paging.next}
          pageOfLabel={paging.pageOf}
          totalLabel={paging.total}
          onPrevious={() => setPage((p) => Math.max(1, p - 1))}
          onNext={() => setPage((p) => Math.min(pages, p + 1))}
        />
      </div>
    </Modal>
  );
}
