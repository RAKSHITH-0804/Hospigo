'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SettingsHelp } from '@/components/settings/settings-help';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { ErrorState } from '@/components/states/error-state';
import { settingsScreenConfig, staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor } from '@/lib/patients/client';
import { createSupplier, listSuppliers, updateSupplier } from '@/lib/pharmacy/supplier-client';
import { supplierErrorMessage } from '@/lib/pharmacy/supplier-errors';
import {
  PHARMACY_SUPPLIER_ROUTES,
  type SupplierActiveFilter,
  type SupplierInput,
  type SupplierRow,
  type SuppliersResponse,
} from '@/lib/pharmacy/supplier-types';
import { NewIcon, PageActions } from '@/components/pharmacy/page-actions';
import { Panel } from '@/components/ui/panel';

const copy = staffCopy.pharmacy.suppliers;
const paging = staffCopy.pagination;

type Flash = { kind: 'ok' | 'error'; text: string } | null;

type Draft = {
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  drugLicenceNo: string;
  active: boolean;
};

const EMPTY_DRAFT: Draft = {
  code: '',
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  address: '',
  gstin: '',
  drugLicenceNo: '',
  active: true,
};

const draftOf = (row: SupplierRow): Draft => ({
  code: row.code,
  name: row.name,
  contactPerson: row.contactPerson ?? '',
  phone: row.phone ?? '',
  email: row.email ?? '',
  address: row.address ?? '',
  gstin: row.gstin ?? '',
  drugLicenceNo: row.drugLicenceNo ?? '',
  active: row.active,
});

const blankToNull = (text: string): string | null => (text.trim() === '' ? null : text.trim());

function inputOf(draft: Draft, adding: boolean): SupplierInput {
  return {
    ...(adding ? { code: draft.code.trim() } : {}),
    name: draft.name.trim(),
    contactPerson: blankToNull(draft.contactPerson),
    phone: blankToNull(draft.phone),
    email: blankToNull(draft.email),
    address: blankToNull(draft.address),
    gstin: blankToNull(draft.gstin),
    drugLicenceNo: blankToNull(draft.drugLicenceNo),
    active: draft.active,
  };
}

/**
 * Pharmacy, Suppliers: the supplier list of the hospital. Search, filter active, add one, edit one, upload a
 * list or download it. The API checks the permission and every value.
 */
export function SuppliersScreen({
  initial,
  initialErrorCode,
  canWrite,
}: {
  initial: SuppliersResponse | null;
  initialErrorCode: string | null;
  canWrite: boolean;
}) {
  const [data, setData] = useState(initial);
  const [q, setQ] = useState('');
  const [active, setActive] = useState<SupplierActiveFilter>('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(
    initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  );
  const [reloadTick, setReloadTick] = useState(0);
  const [flash, setFlash] = useState<Flash>(null);
  const [editing, setEditing] = useState<SupplierRow | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const busy = useRef(false);
  const first = useRef(true);

  useEffect(() => {
    if (flash?.kind !== 'ok') {
      return;
    }
    const timer = setTimeout(() => setFlash(null), settingsScreenConfig.savedMessageMs);
    return () => clearTimeout(timer);
  }, [flash]);

  // Search, filter, page and a saved change ask the API again (after a short pause while typing).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let live = true;
    const timer = setTimeout(
      () => {
        setLoading(true);
        setListError(null);
        void listSuppliers({ q: q.trim(), active, page }).then((result) => {
          if (!live) {
            return;
          }
          setLoading(false);
          if (result.ok) {
            setData(result.data);
          } else {
            setListError(errorMessageFor(result.code));
          }
        });
      },
      q ? staffScreenConfig.searchDebounceMs : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, active, page, reloadTick]);

  function openEdit(row: SupplierRow) {
    setFlash(null);
    setEditing(row);
    setDraft(draftOf(row));
    setDialogError(null);
  }

  function openAdd() {
    setFlash(null);
    setEditing('new');
    setDraft(EMPTY_DRAFT);
    setDialogError(null);
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setDialogError(null);
  };

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || !editing) {
      return;
    }
    busy.current = true;
    setSaving(true);
    setDialogError(null);
    const adding = editing === 'new';
    const body = inputOf(draft, adding);
    const result = adding
      ? await createSupplier(body)
      : await updateSupplier((editing as SupplierRow).id, body);
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      setDialogError(supplierErrorMessage(result));
      return;
    }
    setEditing(null);
    setFlash({ kind: 'ok', text: adding ? copy.added : copy.saved });
    setReloadTick((n) => n + 1);
  }

  if (!data) {
    return (
      <ErrorState
        message={listError ?? copy.loadError}
        onRetry={() => setReloadTick((n) => n + 1)}
      />
    );
  }

  const totalPages = Math.max(Math.ceil(data.total / data.pageSize), 1);
  const columns: DataTableColumn<SupplierRow>[] = [
    {
      id: 'name',
      header: copy.columns.name,
      cell: (r) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{r.name}</span>
          <span className="type-small text-muted-foreground">{r.code}</span>
        </div>
      ),
    },
    {
      id: 'contact',
      header: copy.columns.contact,
      hideOnPhone: true,
      cell: (r) => (
        <div className="flex flex-col">
          <span>{r.contactPerson ?? copy.none}</span>
          <span className="type-small text-muted-foreground">
            {[r.phone, r.email].filter(Boolean).join(' · ') || copy.none}
          </span>
        </div>
      ),
    },
    {
      id: 'gstin',
      labelOnPhone: true,
      header: copy.columns.gstin,
      hideOnPhone: true,
      cell: (r) => r.gstin ?? copy.none,
    },
    {
      id: 'licence',
      labelOnPhone: true,
      header: copy.columns.licence,
      hideOnPhone: true,
      cell: (r) => r.drugLicenceNo ?? copy.none,
    },
    {
      id: 'status',
      header: copy.columns.status,
      cell: (r) => (
        <Badge variant={r.active ? 'success' : 'neutral'}>
          {r.active ? copy.statusActive : copy.statusInactive}
        </Badge>
      ),
    },
    ...(canWrite
      ? [
          {
            id: 'actions',
            header: '',
            cell: (r: SupplierRow) => (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-haspopup="dialog"
                aria-label={`${r.name}: ${copy.edit}`}
                onClick={() => openEdit(r)}
              >
                {copy.edit}
              </Button>
            ),
          } satisfies DataTableColumn<SupplierRow>,
        ]
      : []),
  ];

  const statusItems = (['', 'true', 'false'] as const).map((value) => ({
    value,
    label: copy.status[value] ?? value,
  }));
  const editingRow = editing && editing !== 'new' ? editing : null;

  return (
    <Panel
      title={copy.title}
      table
      action={
        <div className="ph-tools">
          {canWrite ? (
            <a className="ui-panel-link touch-target" href="/app/settings/upload-lists">
              {copy.upload}
            </a>
          ) : null}
          <a className="ui-panel-link touch-target" href={PHARMACY_SUPPLIER_ROUTES.export}>
            {copy.download}
          </a>
          <SearchBox
            label={copy.searchLabel}
            placeholder={copy.searchPlaceholder}
            value={q}
            maxLength={60}
            onChange={(event) => {
              setQ(event.target.value);
              setPage(1);
            }}
          />
        </div>
      }
    >
      {canWrite ? (
        <PageActions>
          <Button type="button" onClick={openAdd}>
            <NewIcon />
            {copy.add}
          </Button>
        </PageActions>
      ) : null}
      <div className="ph-panel-body">
        <FilterTabs
          label={copy.statusLabel}
          items={statusItems}
          value={active}
          onChange={(value) => {
            setActive(value as SupplierActiveFilter);
            setPage(1);
          }}
        />

        {flash && !editing ? (
          <p
            role={flash.kind === 'error' ? 'alert' : 'status'}
            className={`type-label ${flash.kind === 'error' ? 'text-destructive' : 'text-foreground'}`}
          >
            {flash.text}
          </p>
        ) : null}
        {listError ? (
          <Alert tone="danger">
            {listError}{' '}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReloadTick((n) => n + 1)}
            >
              {copy.retry}
            </Button>
          </Alert>
        ) : null}

        {data.items.length === 0 ? (
          <p className="type-label text-muted-foreground">
            {q || active ? copy.empty : copy.emptyAll}
          </p>
        ) : (
          <div aria-busy={loading || undefined}>
            <DataTable<SupplierRow>
              ariaLabel={copy.title}
              stacksBelow="snug"
              columns={columns}
              rows={data.items}
              stackOnPhone
            />
          </div>
        )}
        <Pagination
          page={data.page}
          totalPages={totalPages}
          total={data.total}
          previousLabel={paging.previous}
          nextLabel={paging.next}
          pageOfLabel={paging.pageOf}
          totalLabel={paging.total}
          onPrevious={() => setPage((p) => Math.max(p - 1, 1))}
          onNext={() => setPage((p) => Math.min(p + 1, totalPages))}
        />

        <SettingsHelp pageId="pharmacy-suppliers" page={copy.help} />

        {editing ? (
          <Modal
            title={editingRow ? copy.editTitle.replace('{name}', editingRow.name) : copy.addTitle}
            onClose={() => setEditing(null)}
            form
          >
            <form className="section-stack" noValidate onSubmit={(event) => void onSave(event)}>
              {dialogError ? <Alert tone="danger">{dialogError}</Alert> : null}
              <fieldset disabled={saving} className="section-stack">
                <div className="form-grid">
                  <InputField
                    label={copy.labels.code}
                    hint={copy.hints.code}
                    value={draft.code}
                    maxLength={40}
                    disabled={editingRow !== null}
                    onChange={(event) => set('code', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.name}
                    value={draft.name}
                    maxLength={150}
                    onChange={(event) => set('name', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.contactPerson}
                    value={draft.contactPerson}
                    maxLength={100}
                    onChange={(event) => set('contactPerson', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.phone}
                    inputMode="tel"
                    value={draft.phone}
                    maxLength={30}
                    onChange={(event) => set('phone', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.email}
                    inputMode="email"
                    value={draft.email}
                    maxLength={120}
                    onChange={(event) => set('email', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.address}
                    value={draft.address}
                    maxLength={300}
                    onChange={(event) => set('address', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.gstin}
                    hint={copy.hints.gstin}
                    value={draft.gstin}
                    maxLength={20}
                    onChange={(event) => set('gstin', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.drugLicenceNo}
                    hint={copy.hints.drugLicenceNo}
                    value={draft.drugLicenceNo}
                    maxLength={60}
                    onChange={(event) => set('drugLicenceNo', event.target.value)}
                  />
                </div>
                <Checkbox
                  checked={draft.active}
                  onChange={(event) => set('active', event.target.checked)}
                  label={copy.labels.active}
                  hint={copy.hints.active}
                />
              </fieldset>
              <div className="ph-dialog-foot">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setEditing(null)}
                >
                  {copy.cancel}
                </Button>
                <Button type="submit" disabled={saving} className="touch-target">
                  {saving ? copy.saving : copy.save}
                </Button>
              </div>
            </form>
          </Modal>
        ) : null}
      </div>
    </Panel>
  );
}
