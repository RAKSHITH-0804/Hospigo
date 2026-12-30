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
import { settingsScreenConfig, staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor } from '@/lib/patients/client';
import {
  adjustConsumable,
  createConsumable,
  listConsumables,
  updateConsumable,
} from '@/lib/radiology/client';
import { radiologyErrorMessage } from '@/lib/radiology/errors';
import type { ConsumableInput, ConsumableRow, ConsumablesResponse } from '@/lib/radiology/types';

const copy = staffCopy.radiology.consumables;
const kinds = staffCopy.radiology.consumableKinds;
const reasons = staffCopy.radiology.errors.reasons;
const paging = staffCopy.pagination;
const heading = staffCopy.settings.pageHeadings.radiologyConsumables ?? '';

type Dialog =
  { mode: 'add' } | { mode: 'edit'; row: ConsumableRow } | { mode: 'adjust'; row: ConsumableRow };

type Draft = {
  code: string;
  name: string;
  kind: string;
  unit: string;
  level: string;
  opening: string;
  active: boolean;
  delta: string;
  reason: string;
};

const EMPTY_DRAFT: Draft = {
  code: '',
  name: '',
  kind: 'CONTRAST',
  unit: '',
  level: '0',
  opening: '0',
  active: true,
  delta: '',
  reason: '',
};

/** A whole number typed in a box; null when it is not one (the API checks the range). */
const wholeNumber = (text: string): number | null =>
  /^-?\d{1,7}$/.test(text.trim()) ? Number(text.trim()) : null;

/**
 * Settings, Radiology, Contrast and film: the items of the active branch with one count each. Add an item, change its
 * name, unit or low-stock level, switch it off, or correct the count with a written reason. No batches and no expiry.
 * The API checks the permissions and never lets a count go below zero.
 */
export function ConsumablesScreen({
  initial,
  initialErrorCode,
  canManage,
  canAdjust,
}: {
  initial: ConsumablesResponse | null;
  initialErrorCode: string | null;
  canManage: boolean;
  canAdjust: boolean;
}) {
  const [data, setData] = useState(initial);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [lowOnly, setLowOnly] = useState<'' | 'low'>('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(
    initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  );
  const [reloadTick, setReloadTick] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const busy = useRef(false);
  const first = useRef(true);

  useEffect(() => {
    if (!flash) {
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
        void listConsumables({ q: q.trim(), kind, lowOnly: lowOnly === 'low', page }).then(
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
  }, [q, kind, lowOnly, page, reloadTick]);

  function open(next: Dialog) {
    setFlash(null);
    setDialog(next);
    setDialogError(null);
    if (next.mode === 'edit') {
      const r = next.row;
      setDraft({
        ...EMPTY_DRAFT,
        code: r.code,
        name: r.name,
        kind: r.kind,
        unit: r.unit,
        level: String(r.lowStockLevel),
        active: r.active,
      });
    } else {
      setDraft(EMPTY_DRAFT);
    }
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setDialogError(null);
  };

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || !dialog) {
      return;
    }
    let result;
    if (dialog.mode === 'adjust') {
      const delta = wholeNumber(draft.delta);
      if (delta === null) {
        setDialogError(reasons.NOT_A_WHOLE_NUMBER ?? copy.loadError);
        return;
      }
      busy.current = true;
      setSaving(true);
      result = await adjustConsumable(dialog.row.id, { delta, reason: draft.reason.trim() });
    } else {
      const level = wholeNumber(draft.level);
      const opening = wholeNumber(draft.opening);
      if (level === null || (dialog.mode === 'add' && opening === null)) {
        setDialogError(reasons.NOT_A_WHOLE_NUMBER ?? copy.loadError);
        return;
      }
      const body: ConsumableInput = {
        ...(dialog.mode === 'add'
          ? { code: draft.code.trim(), openingQuantity: opening ?? 0 }
          : { active: draft.active }),
        name: draft.name.trim(),
        kind: draft.kind,
        unit: draft.unit.trim(),
        lowStockLevel: level,
      };
      busy.current = true;
      setSaving(true);
      result =
        dialog.mode === 'add'
          ? await createConsumable(body)
          : await updateConsumable(dialog.row.id, body);
    }
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      setDialogError(radiologyErrorMessage(result));
      return;
    }
    setDialog(null);
    setFlash(
      dialog.mode === 'add' ? copy.added : dialog.mode === 'adjust' ? copy.adjusted : copy.saved,
    );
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
  const columns: DataTableColumn<ConsumableRow>[] = [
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
      cell: (r) => kinds[r.kind] ?? r.kind,
    },
    {
      id: 'count',
      labelOnPhone: true,
      header: copy.columns.count,
      cell: (r) => (
        <div className="cluster">
          <span>
            {copy.countLine.replace('{onHand}', String(r.onHand)).replace('{unit}', r.unit)}
          </span>
          {r.low ? <Badge variant="warning">{copy.low}</Badge> : null}
        </div>
      ),
    },
    {
      id: 'level',
      labelOnPhone: true,
      header: copy.columns.level,
      hideOnPhone: true,
      cell: (r) => (r.lowStockLevel > 0 ? String(r.lowStockLevel) : '—'),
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
    ...(canManage || canAdjust
      ? [
          {
            id: 'actions',
            header: '',
            cell: (r: ConsumableRow) => (
              <div className="cluster">
                {canAdjust ? (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    aria-haspopup="dialog"
                    aria-label={`${r.name}: ${copy.adjust}`}
                    onClick={() => open({ mode: 'adjust', row: r })}
                  >
                    {copy.adjust}
                  </Button>
                ) : null}
                {canManage ? (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    aria-haspopup="dialog"
                    aria-label={`${r.name}: ${copy.edit}`}
                    onClick={() => open({ mode: 'edit', row: r })}
                  >
                    {copy.edit}
                  </Button>
                ) : null}
              </div>
            ),
          } satisfies DataTableColumn<ConsumableRow>,
        ]
      : []),
  ];

  const lowItems = [
    { value: '' as const, label: copy.allItems },
    { value: 'low' as const, label: copy.lowOnly },
  ];
  const adjusting = dialog?.mode === 'adjust' ? dialog.row : null;
  const title =
    dialog?.mode === 'add'
      ? copy.addTitle
      : dialog?.mode === 'edit'
        ? copy.editTitle.replace('{name}', dialog.row.name)
        : adjusting
          ? copy.adjustTitle.replace('{name}', adjusting.name)
          : '';

  return (
    <div className="rad-list rad-settings">
      <div className="ui-panel-head">
        <CardHeading className="ui-panel-title">{heading}</CardHeading>
        {canManage ? (
          <div className="rad-head-actions">
            <Button type="button" onClick={() => open({ mode: 'add' })}>
              <Plus aria-hidden="true" className="size-[var(--size-icon-menu)]" />
              {copy.add}
            </Button>
          </div>
        ) : null}
      </div>

      <FilterTabs
        label={copy.stockLabel}
        items={lowItems}
        value={lowOnly}
        onChange={(value) => {
          setLowOnly(value as '' | 'low');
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
            value={kind}
            onChange={(event) => {
              setKind(event.target.value);
              setPage(1);
            }}
          >
            <option value="">{copy.allKinds}</option>
            {Object.entries(kinds).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
      </div>

      {flash && !dialog ? (
        <p role="status" className="type-label text-foreground">
          {flash}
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
          {q || kind || lowOnly ? copy.empty : copy.emptyAll}
        </p>
      ) : (
        <div aria-busy={loading || undefined}>
          <DataTable<ConsumableRow>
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

      {dialog ? (
        <Modal title={title} onClose={() => setDialog(null)} form>
          <form className="section-stack" noValidate onSubmit={(event) => void onSave(event)}>
            {dialogError ? <Alert tone="danger">{dialogError}</Alert> : null}
            <fieldset disabled={saving} className="section-stack">
              {adjusting ? (
                <div className="form-grid">
                  <InputField
                    label={copy.labels.delta}
                    hint={copy.hints.delta}
                    inputMode="numeric"
                    value={draft.delta}
                    maxLength={9}
                    onChange={(event) => set('delta', event.target.value)}
                  />
                  <InputField
                    label={copy.labels.reason}
                    hint={copy.hints.reason}
                    value={draft.reason}
                    maxLength={300}
                    onChange={(event) => set('reason', event.target.value)}
                  />
                </div>
              ) : (
                <>
                  <div className="form-grid">
                    <InputField
                      label={copy.labels.code}
                      hint={copy.hints.code}
                      value={draft.code}
                      maxLength={40}
                      disabled={dialog.mode === 'edit'}
                      onChange={(event) => set('code', event.target.value)}
                    />
                    <InputField
                      label={copy.labels.name}
                      value={draft.name}
                      maxLength={150}
                      onChange={(event) => set('name', event.target.value)}
                    />
                    <SelectField
                      label={copy.labels.kind}
                      value={draft.kind}
                      onChange={(event) => set('kind', event.target.value)}
                    >
                      {Object.entries(kinds).map(([code, label]) => (
                        <option key={code} value={code}>
                          {label}
                        </option>
                      ))}
                    </SelectField>
                    <InputField
                      label={copy.labels.unit}
                      hint={copy.hints.unit}
                      value={draft.unit}
                      maxLength={20}
                      onChange={(event) => set('unit', event.target.value)}
                    />
                    <InputField
                      label={copy.labels.level}
                      hint={copy.hints.level}
                      inputMode="numeric"
                      value={draft.level}
                      maxLength={7}
                      onChange={(event) => set('level', event.target.value)}
                    />
                    {dialog.mode === 'add' ? (
                      <InputField
                        label={copy.labels.opening}
                        hint={copy.hints.opening}
                        inputMode="numeric"
                        value={draft.opening}
                        maxLength={7}
                        onChange={(event) => set('opening', event.target.value)}
                      />
                    ) : null}
                  </div>
                  {dialog.mode === 'edit' ? (
                    <Checkbox
                      checked={draft.active}
                      onChange={(event) => set('active', event.target.checked)}
                      label={copy.labels.active}
                    />
                  ) : null}
                </>
              )}
            </fieldset>
            <FormActions footer>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => setDialog(null)}
              >
                {copy.cancel}
              </Button>
              <Button type="submit" disabled={saving} className="touch-target">
                {saving ? copy.saving : adjusting ? copy.apply : copy.save}
              </Button>
            </FormActions>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
