'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SettingsHelp } from '@/components/settings/settings-help';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { ErrorState } from '@/components/states/error-state';
import { settingsScreenConfig, staffScreenConfig } from '@/config/settings';
import { gstText } from '@/lib/pharmacy/billing-format';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor } from '@/lib/patients/client';
import {
  createMedicine,
  listMedicines,
  setMedicineBranch,
  updateMedicine,
} from '@/lib/pharmacy/client';
import { pharmacyErrorMessage } from '@/lib/pharmacy/errors';
import {
  PHARMACY_MEDICINE_ROUTES,
  type MedicineActiveFilter,
  type MedicineBranchFilter,
  type MedicineInput,
  type MedicineRow,
  type MedicinesResponse,
} from '@/lib/pharmacy/types';
import { useDeepLink } from '@/lib/search/use-deep-link';
import { NewIcon, PageActions } from '@/components/pharmacy/page-actions';
import { Panel } from '@/components/ui/panel';

const copy = staffCopy.pharmacy.medicines;
const paging = staffCopy.pagination;

type Flash = { kind: 'ok' | 'error'; text: string } | null;

const wordFor = (map: Record<string, string>, code: string): string => map[code] ?? code;

type Draft = {
  code: string;
  name: string;
  composition: string;
  form: string;
  strength: string;
  unit: string;
  unitsPerPack: string;
  packsPerBox: string;
  packUnit: string;
  canBeSoldLoose: boolean;
  /** True once the person has ticked or unticked Sold loose: until then it follows the units per pack. */
  looseTouched: boolean;
  manufacturer: string;
  schedule: string;
  hsnCode: string;
  /** GST in percent as typed (blank = not set). */
  gstPercent: string;
  expiryStopMonths: string;
  reorderLevel: string;
  active: boolean;
};

const EMPTY_DRAFT: Draft = {
  code: '',
  name: '',
  composition: '',
  form: '',
  strength: '',
  unit: '',
  unitsPerPack: '1',
  packsPerBox: '',
  packUnit: '',
  canBeSoldLoose: false,
  looseTouched: false,
  manufacturer: '',
  schedule: 'NONE',
  hsnCode: '',
  gstPercent: '',
  expiryStopMonths: '',
  reorderLevel: '0',
  active: true,
};

const draftOf = (row: MedicineRow): Draft => ({
  code: row.code,
  name: row.name,
  composition: row.composition ?? '',
  form: row.form ?? '',
  strength: row.strength ?? '',
  unit: row.unit ?? '',
  unitsPerPack: String(row.unitsPerPack),
  packsPerBox: row.packsPerBox === null ? '' : String(row.packsPerBox),
  packUnit: row.packUnit ?? '',
  canBeSoldLoose: row.canBeSoldLoose,
  looseTouched: true,
  manufacturer: row.manufacturer ?? '',
  schedule: row.schedule,
  hsnCode: row.hsnCode ?? '',
  gstPercent: row.gstRateBp === null ? '' : percentOfBp(row.gstRateBp),
  expiryStopMonths: row.expiryStopMonths === null ? '' : String(row.expiryStopMonths),
  reorderLevel: String(row.reorderLevel),
  active: row.active,
});

/** 500 -> "5", 1250 -> "12.5". */
const percentOfBp = (bp: number): string => String(bp / 100);

/** "5" -> 500, "12.5" -> 1250, blank -> null, anything else -> -1 (the API refuses it with a reason). */
const bpOfPercent = (text: string): number | null => {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  return /^\d{1,3}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : -1;
};

const blankToNull = (text: string): string | null => (text.trim() === '' ? null : text.trim());

/** A whole number typed in a box; anything else is sent as NaN-free garbage the API refuses with a reason. */
const wholeNumber = (text: string): number => {
  const t = text.trim();
  return /^\d{1,9}$/.test(t) ? Number(t) : -1;
};

function inputOf(draft: Draft, adding: boolean): MedicineInput {
  return {
    ...(adding ? { code: draft.code.trim() } : {}),
    name: draft.name.trim(),
    composition: blankToNull(draft.composition),
    form: blankToNull(draft.form),
    strength: blankToNull(draft.strength),
    unit: draft.unit === '' ? null : draft.unit,
    unitsPerPack: wholeNumber(draft.unitsPerPack),
    packsPerBox: draft.packsPerBox.trim() === '' ? null : wholeNumber(draft.packsPerBox),
    packUnit: draft.packUnit === '' ? null : draft.packUnit,
    canBeSoldLoose: draft.canBeSoldLoose && wholeNumber(draft.unitsPerPack) > 1,
    manufacturer: blankToNull(draft.manufacturer),
    schedule: draft.schedule,
    hsnCode: blankToNull(draft.hsnCode),
    gstRateBp: bpOfPercent(draft.gstPercent),
    expiryStopMonths:
      draft.expiryStopMonths.trim() === '' ? null : wholeNumber(draft.expiryStopMonths),
    reorderLevel: wholeNumber(draft.reorderLevel),
    active: draft.active,
  };
}

/**
 * Pharmacy, Medicines: the medicine list of the hospital. Search, filter (active, schedule, available in a
 * branch), add one, edit one (and switch it on or off per branch), upload a list or download it. The API
 * checks the permission and every value; the units and schedules come from the API's answer and this
 * screen only adds words for them.
 */
export function MedicinesScreen({
  initial,
  initialErrorCode,
  canWrite,
  activeBranchId,
}: {
  initial: MedicinesResponse | null;
  initialErrorCode: string | null;
  canWrite: boolean;
  activeBranchId: string;
}) {
  const [data, setData] = useState(initial);
  const [q, setQ] = useState('');
  const [active, setActive] = useState<MedicineActiveFilter>('');
  const [schedule, setSchedule] = useState('');
  const [branchEnabled, setBranchEnabled] = useState<MedicineBranchFilter>('');
  const [branchId, setBranchId] = useState(activeBranchId);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(
    initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  );
  const [reloadTick, setReloadTick] = useState(0);
  const [flash, setFlash] = useState<Flash>(null);
  const [editing, setEditing] = useState<MedicineRow | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);
  const busy = useRef(false);
  const first = useRef(true);
  // a medicine chosen in the top bar search: the list shows it, with no filter hiding it
  useDeepLink('find', (code) => {
    setQ(code);
    setActive('');
    setSchedule('');
    setBranchEnabled('');
    setPage(1);
  });

  useEffect(() => {
    if (flash?.kind !== 'ok') {
      return;
    }
    const timer = setTimeout(() => setFlash(null), settingsScreenConfig.savedMessageMs);
    return () => clearTimeout(timer);
  }, [flash]);

  // Search, filters, page and a saved change ask the API again (after a short pause while typing).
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
        void listMedicines({ q: q.trim(), active, schedule, branchEnabled, branchId, page }).then(
          (result) => {
            if (!live) {
              return;
            }
            setLoading(false);
            if (result.ok) {
              setData(result.data);
            } else {
              setListError(errorMessageFor(result.code));
            }
          },
        );
      },
      q ? staffScreenConfig.searchDebounceMs : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, active, schedule, branchEnabled, branchId, page, reloadTick]);

  function openEdit(row: MedicineRow) {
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
      ? await createMedicine(body)
      : await updateMedicine((editing as MedicineRow).id, body);
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      setDialogError(pharmacyErrorMessage(result));
      return;
    }
    setEditing(null);
    setFlash({ kind: 'ok', text: adding ? copy.added : copy.saved });
    setReloadTick((n) => n + 1);
  }

  async function onBranchToggle(row: MedicineRow, branch: string, on: boolean) {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setSwitching(branch);
    setDialogError(null);
    const result = await setMedicineBranch(row.id, branch, on);
    busy.current = false;
    setSwitching(null);
    if (!result.ok) {
      setDialogError(pharmacyErrorMessage(result));
      return;
    }
    setEditing(result.data);
    setFlash({ kind: 'ok', text: copy.branchSaved });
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
  const columns: DataTableColumn<MedicineRow>[] = [
    {
      id: 'name',
      header: copy.columns.name,
      cell: (r) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{r.name}</span>
          <span className="type-small text-muted-foreground">
            {r.code}
            {r.composition ? ` · ${r.composition}` : ''}
          </span>
        </div>
      ),
    },
    {
      id: 'strength',
      header: copy.columns.strength,
      hideOnPhone: true,
      cell: (r) => [r.strength, r.form].filter(Boolean).join(' · ') || copy.none,
    },
    {
      id: 'pack',
      header: copy.columns.pack,
      hideOnPhone: true,
      cell: (r) => (
        <div className="flex flex-col">
          <span>{r.unit ? wordFor(copy.units, r.unit) : copy.none}</span>
          <span className="type-small text-muted-foreground">
            {copy.packLine
              .replace(
                '{pack}',
                r.packUnit ? wordFor(copy.packUnits, r.packUnit) : copy.packDefault,
              )
              .replace('{n}', String(r.unitsPerPack))}
            {r.packsPerBox ? ` · ${copy.boxLine.replace('{n}', String(r.packsPerBox))}` : ''}
            {r.canBeSoldLoose ? ` · ${copy.soldLoose}` : ''}
          </span>
        </div>
      ),
    },
    {
      id: 'schedule',
      header: copy.columns.schedule,
      hideOnPhone: true,
      cell: (r) =>
        r.schedule === 'NONE' ? (
          copy.none
        ) : (
          <Badge variant="warning">{wordFor(copy.schedules, r.schedule)}</Badge>
        ),
    },
    {
      id: 'gst',
      labelOnPhone: true,
      header: copy.columns.gst,
      hideOnPhone: true,
      cell: (r) =>
        r.gstRateBp === null ? (
          <Badge variant="warning" className="ph-nowrap">
            {copy.gstNotSet}
          </Badge>
        ) : (
          <span data-testid="pb-gst-cell">{gstText(r.gstRateBp)}</span>
        ),
    },
    {
      id: 'reorder',
      labelOnPhone: true,
      header: copy.columns.reorder,
      hideOnPhone: true,
      cell: (r) => String(r.reorderLevel),
    },
    {
      id: 'status',
      header: copy.columns.status,
      cell: (r) => (
        <div className="flex flex-col gap-1">
          <Badge variant={r.active ? 'success' : 'neutral'}>
            {r.active ? copy.statusActive : copy.statusInactive}
          </Badge>
          {r.disabledBranchIds.length > 0 ? (
            <span className="type-small text-muted-foreground">
              {copy.branchesOff.replace('{n}', String(r.disabledBranchIds.length))}
            </span>
          ) : null}
        </div>
      ),
    },
    ...(canWrite
      ? [
          {
            id: 'actions',
            header: '',
            cell: (r: MedicineRow) => (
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
          } satisfies DataTableColumn<MedicineRow>,
        ]
      : []),
  ];

  const statusItems = (['', 'true', 'false'] as const).map((value) => ({
    value,
    label: wordFor(copy.status, value),
  }));
  const editingRow = editing && editing !== 'new' ? editing : null;
  // The dialog shows the freshest state of the branch switches (the list reloads behind it).
  const liveRow = editingRow
    ? (data.items.find((r) => r.id === editingRow.id) ?? editingRow)
    : null;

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
          <a className="ui-panel-link touch-target" href={PHARMACY_MEDICINE_ROUTES.export}>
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
            setActive(value as MedicineActiveFilter);
            setPage(1);
          }}
        />
        <div className="ph-toolbar">
          <SelectField
            label={copy.scheduleLabel}
            value={schedule}
            onChange={(event) => {
              setSchedule(event.target.value);
              setPage(1);
            }}
          >
            <option value="">{copy.scheduleAll}</option>
            {data.schedules.map((s) => (
              <option key={s} value={s}>
                {wordFor(copy.schedules, s)}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={copy.branchFilterLabel}
            value={branchEnabled}
            onChange={(event) => {
              setBranchEnabled(event.target.value as MedicineBranchFilter);
              setPage(1);
            }}
          >
            {(['', 'yes', 'no'] as const).map((value) => (
              <option key={value} value={value}>
                {wordFor(copy.branchFilter, value)}
              </option>
            ))}
          </SelectField>
          {branchEnabled !== '' ? (
            <SelectField
              label={copy.branchPickLabel}
              value={branchId}
              onChange={(event) => {
                setBranchId(event.target.value);
                setPage(1);
              }}
            >
              {data.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </SelectField>
          ) : null}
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
            {q || active || schedule || branchEnabled ? copy.empty : copy.emptyAll}
          </p>
        ) : (
          <div aria-busy={loading || undefined}>
            <DataTable<MedicineRow>
              ariaLabel={copy.title}
              stacksBelow="wide"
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

        <SettingsHelp pageId="pharmacy-medicines" page={copy.help} />

        {editing ? (
          <Modal
            wide
            title={editingRow ? copy.editTitle.replace('{name}', editingRow.name) : copy.addTitle}
            onClose={() => setEditing(null)}
            form
            footer={
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setEditing(null)}
                >
                  {copy.cancel}
                </Button>
                <Button
                  type="submit"
                  form="ph-medicine-form"
                  disabled={saving}
                  className="touch-target"
                >
                  {saving ? copy.saving : copy.save}
                </Button>
              </>
            }
          >
            <form
              id="ph-medicine-form"
              className="section-stack"
              noValidate
              onSubmit={(event) => void onSave(event)}
            >
              {dialogError ? <Alert tone="danger">{dialogError}</Alert> : null}
              {flash?.kind === 'ok' ? (
                <p role="status" className="type-label text-foreground">
                  {flash.text}
                </p>
              ) : null}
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
                    label={copy.labels.composition}
                    value={draft.composition}
                    maxLength={300}
                    onChange={(event) => set('composition', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.form}
                    value={draft.form}
                    maxLength={60}
                    onChange={(event) => set('form', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.strength}
                    value={draft.strength}
                    maxLength={60}
                    onChange={(event) => set('strength', event.target.value)}
                  />
                  <SelectField
                    label={copy.labels.unit}
                    value={draft.unit}
                    onChange={(event) => set('unit', event.target.value)}
                  >
                    <option value="">{copy.unitChoose}</option>
                    {data.units.map((u) => (
                      <option key={u} value={u}>
                        {wordFor(copy.units, u)}
                      </option>
                    ))}
                  </SelectField>
                  <InputField
                    label={copy.labels.unitsPerPack}
                    hint={copy.hints.unitsPerPack}
                    inputMode="numeric"
                    value={draft.unitsPerPack}
                    maxLength={6}
                    onChange={(event) => {
                      const value = event.target.value;
                      setDraft((d) => ({
                        ...d,
                        unitsPerPack: value,
                        canBeSoldLoose: d.looseTouched ? d.canBeSoldLoose : wholeNumber(value) > 1,
                      }));
                      setDialogError(null);
                    }}
                  />
                  <SelectField
                    label={copy.labels.packUnit}
                    value={draft.packUnit}
                    onChange={(event) => set('packUnit', event.target.value)}
                  >
                    <option value="">{copy.unitChoose}</option>
                    {data.packUnits.map((u) => (
                      <option key={u} value={u}>
                        {wordFor(copy.packUnits, u)}
                      </option>
                    ))}
                  </SelectField>
                  <InputField
                    label={copy.labels.packsPerBox}
                    hint={copy.hints.packsPerBox}
                    inputMode="numeric"
                    value={draft.packsPerBox}
                    maxLength={5}
                    onChange={(event) => set('packsPerBox', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.manufacturer}
                    value={draft.manufacturer}
                    maxLength={120}
                    onChange={(event) => set('manufacturer', event.target.value)}
                  />
                  <SelectField
                    label={copy.labels.schedule}
                    hint={copy.hints.schedule}
                    value={draft.schedule}
                    onChange={(event) => set('schedule', event.target.value)}
                  >
                    {data.schedules.map((s) => (
                      <option key={s} value={s}>
                        {wordFor(copy.schedules, s)}
                      </option>
                    ))}
                  </SelectField>
                  <InputField
                    label={copy.labels.hsnCode}
                    hint={copy.hints.hsnCode}
                    value={draft.hsnCode}
                    maxLength={20}
                    onChange={(event) => set('hsnCode', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.gstPercent}
                    hint={copy.hints.gstPercent}
                    inputMode="decimal"
                    value={draft.gstPercent}
                    maxLength={6}
                    onChange={(event) => set('gstPercent', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.expiryStopMonths}
                    hint={copy.hints.expiryStopMonths}
                    inputMode="numeric"
                    value={draft.expiryStopMonths}
                    maxLength={2}
                    onChange={(event) => set('expiryStopMonths', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.reorderLevel}
                    hint={copy.hints.reorderLevel}
                    inputMode="numeric"
                    value={draft.reorderLevel}
                    maxLength={8}
                    onChange={(event) => set('reorderLevel', event.target.value)}
                  />
                </div>
                <Checkbox
                  checked={draft.canBeSoldLoose && wholeNumber(draft.unitsPerPack) > 1}
                  disabled={wholeNumber(draft.unitsPerPack) <= 1}
                  onChange={(event) =>
                    setDraft((d) => ({
                      ...d,
                      canBeSoldLoose: event.target.checked,
                      looseTouched: true,
                    }))
                  }
                  label={copy.labels.canBeSoldLoose}
                  hint={copy.hints.canBeSoldLoose}
                />
                <Checkbox
                  checked={draft.active}
                  onChange={(event) => set('active', event.target.checked)}
                  label={copy.labels.active}
                  hint={copy.hints.active}
                />
              </fieldset>

              {liveRow ? (
                <fieldset className="section-stack" disabled={saving || switching !== null}>
                  <legend className="type-label-strong">{copy.branchesTitle}</legend>
                  <p className="type-small text-muted-foreground">{copy.branchesHint}</p>
                  {data.branches.map((b) => (
                    <Checkbox
                      key={b.id}
                      checked={!liveRow.disabledBranchIds.includes(b.id)}
                      disabled={!b.canEdit}
                      onChange={(event) => void onBranchToggle(liveRow, b.id, event.target.checked)}
                      label={copy.branchOn.replace('{name}', b.name)}
                    />
                  ))}
                </fieldset>
              ) : null}
            </form>
          </Modal>
        ) : null}
      </div>
    </Panel>
  );
}
