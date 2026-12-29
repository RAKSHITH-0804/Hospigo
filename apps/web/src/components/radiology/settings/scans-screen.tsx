'use client';

import { Plus } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { FormActions } from '@/components/ui/form-blocks';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { ErrorState } from '@/components/states/error-state';
import { formatPaise, parseRupeesToPaise, paiseToRupeesText } from '@/config/money';
import { settingsScreenConfig, staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { formatDate } from '@/lib/format-datetime';
import { errorMessageFor } from '@/lib/patients/client';
import { createScan, listScans, updateScan } from '@/lib/radiology/client';
import { radiologyErrorMessage } from '@/lib/radiology/errors';
import type { ScanActiveFilter, ScanInput, ScanRow, ScansResponse } from '@/lib/radiology/types';

const copy = staffCopy.radiology.scans;
const kinds = staffCopy.radiology.modalities;
const paging = staffCopy.pagination;
const heading = staffCopy.settings.pageHeadings.radiologyScans ?? '';

type Flash = { kind: 'ok' | 'error'; text: string } | null;

type Draft = {
  code: string;
  name: string;
  modality: string;
  price: string;
  priceFrom: string;
  contrastPossible: boolean;
  preparationNote: string;
  active: boolean;
};

const EMPTY_DRAFT: Draft = {
  code: '',
  name: '',
  modality: '',
  price: '',
  priceFrom: '',
  contrastPossible: false,
  preparationNote: '',
  active: true,
};

const draftOf = (row: ScanRow): Draft => ({
  code: row.code,
  name: row.name,
  modality: row.modality,
  price: row.pricePaise === null ? '' : paiseToRupeesText(row.pricePaise),
  priceFrom: '',
  contrastPossible: row.contrastPossible,
  preparationNote: row.preparationNote ?? '',
  active: row.active,
});

/**
 * Settings, Radiology, Scans and prices: the scans of the hospital. Search, filter by kind and status, add one, change
 * one (its price becomes a new version of the price history). A scan is never deleted, only switched off. The API
 * checks the permission, the kinds Indigo switched on and every value.
 */
export function ScansScreen({
  initial,
  initialErrorCode,
  canWrite,
  canUpload,
}: {
  initial: ScansResponse | null;
  initialErrorCode: string | null;
  canWrite: boolean;
  canUpload: boolean;
}) {
  const [data, setData] = useState(initial);
  const [q, setQ] = useState('');
  const [modality, setModality] = useState('');
  const [active, setActive] = useState<ScanActiveFilter>('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(
    initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  );
  const [reloadTick, setReloadTick] = useState(0);
  const [flash, setFlash] = useState<Flash>(null);
  const [editing, setEditing] = useState<ScanRow | 'new' | null>(null);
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
        void listScans({ q: q.trim(), modality, active, page }).then((result) => {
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
  }, [q, modality, active, page, reloadTick]);

  const enabledKinds = (data?.modalities ?? []).filter((m) => m.enabled).map((m) => m.code);

  function openEdit(row: ScanRow) {
    setFlash(null);
    setEditing(row);
    setDraft(draftOf(row));
    setDialogError(null);
  }

  function openAdd() {
    setFlash(null);
    setEditing('new');
    setDraft({ ...EMPTY_DRAFT, modality: enabledKinds[0] ?? '' });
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
    const adding = editing === 'new';
    const price = draft.price.trim() === '' ? undefined : parseRupeesToPaise(draft.price);
    if (price === null) {
      setDialogError(staffCopy.radiology.errors.reasons.NOT_A_WHOLE_NUMBER ?? copy.loadError);
      return;
    }
    const current = adding ? null : (editing as ScanRow);
    // a price is sent only when it is new or has changed (a repeated price would only be an empty version)
    const priceChanged = price !== undefined && (adding || price !== current?.pricePaise);
    const note = draft.preparationNote.trim();
    const body: ScanInput = {
      ...(adding ? { code: draft.code.trim() } : {}),
      name: draft.name.trim(),
      modality: draft.modality,
      contrastPossible: draft.contrastPossible,
      // a blank note clears an old one when changing, and is simply left out when adding
      ...(note !== '' ? { preparationNote: note } : adding ? {} : { preparationNote: null }),
      ...(adding ? {} : { active: draft.active }),
      ...(priceChanged ? { pricePaise: price } : {}),
      ...(priceChanged && draft.priceFrom ? { priceFrom: draft.priceFrom } : {}),
    };
    busy.current = true;
    setSaving(true);
    setDialogError(null);
    const result = adding ? await createScan(body) : await updateScan(current!.id, body);
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      setDialogError(radiologyErrorMessage(result));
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
  const columns: DataTableColumn<ScanRow>[] = [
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
      id: 'kind',
      header: copy.columns.kind,
      hideOnPhone: true,
      cell: (r) => kinds[r.modality] ?? r.modality,
    },
    {
      id: 'price',
      labelOnPhone: true,
      header: copy.columns.price,
      cell: (r) => (
        <div className="flex flex-col">
          <span>{r.pricePaise === null ? copy.none : formatPaise(r.pricePaise)}</span>
          {r.nextPricePaise !== null && r.nextFrom ? (
            <span className="type-small text-muted-foreground">
              {copy.priceNext
                .replace('{price}', formatPaise(r.nextPricePaise))
                .replace('{date}', formatDate(r.nextFrom))}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'contrast',
      header: copy.columns.contrast,
      hideOnPhone: true,
      cell: (r) => (r.contrastPossible ? copy.contrastYes : copy.contrastNo),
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
            cell: (r: ScanRow) => (
              <Button
                type="button"
                variant="link"
                size="sm"
                aria-haspopup="dialog"
                aria-label={`${r.name}: ${copy.edit}`}
                onClick={() => openEdit(r)}
              >
                {copy.edit}
              </Button>
            ),
          } satisfies DataTableColumn<ScanRow>,
        ]
      : []),
  ];

  const statusItems = (['', 'true', 'false'] as const).map((value) => ({
    value,
    label: copy.status[value] ?? value,
  }));
  const editingRow = editing && editing !== 'new' ? editing : null;
  // a scan keeps its kind even if Indigo has since switched that kind off; new choices are the kinds that are on
  const kindChoices = [...new Set([...enabledKinds, ...(editingRow ? [editingRow.modality] : [])])];

  return (
    <div className="rad-list rad-settings">
      <div className="ui-panel-head">
        <CardHeading className="ui-panel-title">{heading}</CardHeading>
        <div className="rad-head-actions">
          {canUpload ? (
            <a className="ui-panel-link touch-target" href="/app/settings/upload-lists">
              {copy.upload}
            </a>
          ) : null}
          {canWrite ? (
            <Button type="button" onClick={openAdd} disabled={enabledKinds.length === 0}>
              <Plus aria-hidden="true" className="size-[var(--size-icon-menu)]" />
              {copy.add}
            </Button>
          ) : null}
        </div>
      </div>
      {enabledKinds.length === 0 ? <Alert tone="info">{copy.noKinds}</Alert> : null}

      <FilterTabs
        label={copy.statusLabel}
        items={statusItems}
        value={active}
        onChange={(value) => {
          setActive(value as ScanActiveFilter);
          setPage(1);
        }}
      />
      <div className="rad-tools">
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
        <div className="rad-inline-select">
          <SelectField
            label={copy.kindLabel}
            hideLabel
            value={modality}
            onChange={(event) => {
              setModality(event.target.value);
              setPage(1);
            }}
          >
            <option value="">{copy.allKinds}</option>
            {data.modalities.map((m) => (
              <option key={m.code} value={m.code}>
                {kinds[m.code] ?? m.code}
              </option>
            ))}
          </SelectField>
        </div>
      </div>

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
          {q || active || modality ? copy.empty : copy.emptyAll}
        </p>
      ) : (
        <div aria-busy={loading || undefined}>
          <DataTable<ScanRow>
            ariaLabel={copy.title}
            columns={columns}
            rows={data.items}
            stackOnPhone
            stacksBelow="tight"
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
                <SelectField
                  label={copy.labels.modality}
                  value={draft.modality}
                  onChange={(event) => set('modality', event.target.value)}
                >
                  {kindChoices.map((code) => (
                    <option key={code} value={code}>
                      {kinds[code] ?? code}
                      {enabledKinds.includes(code) ? '' : ` (${copy.hints.modalityOff})`}
                    </option>
                  ))}
                </SelectField>
                <InputField
                  label={copy.labels.price}
                  hint={copy.hints.price}
                  inputMode="decimal"
                  value={draft.price}
                  maxLength={12}
                  onChange={(event) => set('price', event.target.value)}
                />
                <InputField
                  label={copy.labels.priceFrom}
                  hint={copy.hints.priceFrom}
                  type="date"
                  value={draft.priceFrom}
                  onChange={(event) => set('priceFrom', event.target.value)}
                />
                <InputField
                  label={copy.labels.note}
                  hint={copy.hints.note}
                  value={draft.preparationNote}
                  maxLength={300}
                  onChange={(event) => set('preparationNote', event.target.value)}
                />
              </div>
              <Checkbox
                checked={draft.contrastPossible}
                onChange={(event) => set('contrastPossible', event.target.checked)}
                label={copy.labels.contrast}
              />
              {editingRow ? (
                <Checkbox
                  checked={draft.active}
                  onChange={(event) => set('active', event.target.checked)}
                  label={copy.labels.active}
                />
              ) : null}
            </fieldset>
            <FormActions footer>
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
            </FormActions>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
