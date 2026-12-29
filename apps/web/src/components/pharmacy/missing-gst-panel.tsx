'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { staffCopy } from '@/config/staff-copy';
import { billingGet, billingSend } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import type { MissingGstRow, Paged } from '@/lib/pharmacy/billing-types';
import { bpOfPercentText } from '@/lib/pharmacy/billing-format';
import { oneIfOne } from '@/lib/pharmacy/plural';

const copy = staffCopy.pharmacy.billing.lists.missingGst;
const paging = staffCopy.pagination;

/** Active medicines with no GST rate, with a bulk "set GST" for the ticked ones. Shown under the Medicines list. */
export function MissingGstPanel({
  canWrite,
  onChanged,
}: {
  canWrite: boolean;
  onChanged?: () => void;
}) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<MissingGstRow> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [percent, setPercent] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const res = await billingGet<Paged<MissingGstRow>>(
        'alerts/missing-gst',
        { q: q.trim() || undefined, page },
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
    [q, page],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void load(controller.signal), q ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, q]);

  const rows = data?.items ?? [];
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const allOnPage = rows.length > 0 && rows.every((r) => picked.has(r.id));

  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const togglePage = () =>
    setPicked((s) => {
      const next = new Set(s);
      for (const r of rows) {
        if (allOnPage) next.delete(r.id);
        else next.add(r.id);
      }
      return next;
    });

  async function apply() {
    const bp = bpOfPercentText(percent);
    if (bp === null) {
      setFormError(staffCopy.pharmacy.billing.errors.reasons.GST_INVALID ?? '');
      return;
    }
    setBusy(true);
    setFormError(null);
    const res = await billingSend<{ updated: number }>('PATCH', 'medicines-gst/bulk', {
      medicineIds: [...picked],
      gstRateBp: bp,
    });
    setBusy(false);
    if (!res.ok) {
      setFormError(billingErrorMessage(res));
      return;
    }
    setDone(
      oneIfOne(
        copy.done.replace('{n}', String(res.data.updated ?? picked.size)),
        res.data.updated ?? picked.size,
      ),
    );
    setPicked(new Set());
    setOpen(false);
    setPercent('');
    await load();
    onChanged?.();
  }

  const columns: DataTableColumn<MissingGstRow>[] = [
    ...(canWrite
      ? [
          {
            id: 'pick',
            header: '',
            cell: (r: MissingGstRow) => (
              <input
                type="checkbox"
                checked={picked.has(r.id)}
                onChange={() => toggle(r.id)}
                aria-label={copy.selectRow.replace('{name}', r.name)}
              />
            ),
          },
        ]
      : []),
    { id: 'name', header: copy.name, cell: (r) => r.name },
    { id: 'code', header: copy.code, hideOnPhone: true, cell: (r) => r.code },
    { id: 'hsn', header: copy.hsn, hideOnPhone: true, cell: (r) => r.hsnCode ?? copy.none },
  ];

  if (data && data.total === 0 && !q && !done) {
    return null;
  }

  return (
    <section
      className="ui-panel ui-panel-table"
      id="missing-gst"
      aria-labelledby="pb-missing-gst-title"
      data-testid="pb-missing-gst"
    >
      <div className="ui-panel-head">
        <h2 id="pb-missing-gst-title" className="ui-panel-title">
          {copy.title}
        </h2>
      </div>
      <p className="ph-panel-hint">{copy.hint}</p>
      <div className="ph-panel-body">
        <div className="flex flex-wrap items-center gap-[var(--sp-3)]">
          <SearchBox
            label={copy.search}
            placeholder={copy.search}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
          {canWrite ? (
            <>
              <Checkbox checked={allOnPage} onChange={togglePage} label={copy.selectPage} />
              <Button
                type="button"
                disabled={picked.size === 0}
                onClick={() => {
                  setFormError(null);
                  setOpen(true);
                }}
              >
                {copy.setFor.replace('{n}', String(picked.size))}
              </Button>
            </>
          ) : null}
        </div>
        {done ? <Alert tone="info">{done}</Alert> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {data ? (
          data.items.length === 0 ? (
            <p className="type-small text-muted-foreground">{copy.empty}</p>
          ) : (
            <DataTable columns={columns} rows={rows} ariaLabel={copy.title} stackOnPhone />
          )
        ) : (
          <p className="type-small text-muted-foreground">
            {staffCopy.pharmacy.billing.lists.loading}
          </p>
        )}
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
        {open ? (
          <Modal
            title={oneIfOne(copy.dialogTitle.replace('{n}', String(picked.size)), picked.size)}
            onClose={() => setOpen(false)}
            form
          >
            <form
              className="section-stack"
              onSubmit={(e) => {
                e.preventDefault();
                void apply();
              }}
            >
              <InputField
                label={copy.percentLabel}
                hint={copy.percentHint}
                inputMode="decimal"
                value={percent}
                maxLength={6}
                onChange={(e) => setPercent(e.target.value)}
                error={formError ?? undefined}
                autoFocus
              />
              <div className="ph-dialog-foot">
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  {copy.cancel}
                </Button>
                <Button type="submit" disabled={busy || percent.trim() === ''}>
                  {copy.apply}
                </Button>
              </div>
            </form>
          </Modal>
        ) : null}
      </div>
    </section>
  );
}
