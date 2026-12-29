'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SettingBlock } from '@/components/settings/setting-block';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { FormActions } from '@/components/ui/form-blocks';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { ErrorState } from '@/components/states/error-state';
import { settingsScreenConfig, staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { masterErrorMessage } from '@/lib/masters/errors';
import { errorMessageFor } from '@/lib/patients/client';
import {
  changeTestCategory,
  confirmSuggestions,
  listSuggestions,
  listTests,
} from '@/lib/test-categories/client';
import type {
  SuggestionRow,
  TestCategory,
  TestCategoryFilter,
  TestRow,
  TestsResponse,
} from '@/lib/test-categories/types';

const copy = staffCopy.masters.tests;
const paging = staffCopy.pagination;

type Flash = { kind: 'ok' | 'error'; text: string } | null;
type Suggestions = SuggestionRow[] | 'error' | null;

const wordFor = (map: Record<string, string>, code: string): string => map[code] ?? code;

/**
 * Settings, OPD, Tests: every test with its category (Lab or Radiology) and, for Radiology, the kind
 * of scan. Filter by category, search, edit one test, or look at the lab tests whose name looks like
 * a scan and move only the ticked ones. Nothing changes without a click. The API checks the
 * permission and every value; the categories and the kinds of scan come from the API's answer.
 */
export function TestsScreen({
  initial,
  initialErrorCode,
}: {
  initial: TestsResponse | null;
  initialErrorCode: string | null;
}) {
  const [data, setData] = useState(initial);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<TestCategoryFilter>('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(
    initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  );
  const [reloadTick, setReloadTick] = useState(0);
  const [flash, setFlash] = useState<Flash>(null);
  const [editing, setEditing] = useState<TestRow | null>(null);
  const [draftCategory, setDraftCategory] = useState<TestCategory>('LAB');
  const [draftModality, setDraftModality] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestions>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [moving, setMoving] = useState(false);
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
        void listTests({ q: q.trim(), category, page }).then((result) => {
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
  }, [q, category, page, reloadTick]);

  function openEdit(row: TestRow) {
    setEditing(row);
    setDraftCategory(row.category);
    setDraftModality(row.modality ?? '');
    setDialogError(null);
  }

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || !editing) {
      return;
    }
    busy.current = true;
    setSaving(true);
    setDialogError(null);
    const result = await changeTestCategory(editing.id, {
      category: draftCategory,
      modality: draftCategory === 'RADIOLOGY' ? draftModality || null : null,
    });
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      setDialogError(masterErrorMessage(result));
      return;
    }
    setEditing(null);
    setFlash({ kind: 'ok', text: copy.saved });
    setReloadTick((n) => n + 1);
  }

  async function findSuggestions() {
    setSuggestOpen(true);
    setSuggestions(null);
    setTicked(new Set());
    const result = await listSuggestions();
    setSuggestions(result.ok ? result.data.items : 'error');
  }

  function toggleTick(id: string, on: boolean) {
    setTicked((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function moveTicked() {
    if (busy.current || ticked.size === 0) {
      return;
    }
    busy.current = true;
    setMoving(true);
    const result = await confirmSuggestions([...ticked]);
    busy.current = false;
    setMoving(false);
    setConfirming(false);
    if (!result.ok) {
      setFlash({ kind: 'error', text: masterErrorMessage(result) });
      return;
    }
    setFlash({ kind: 'ok', text: copy.moved.replace('{n}', String(result.data.moved)) });
    setTicked(new Set());
    setReloadTick((n) => n + 1);
    const again = await listSuggestions();
    setSuggestions(again.ok ? again.data.items : 'error');
  }

  if (!data) {
    return (
      <SettingBlock title={copy.title} description={copy.description}>
        <ErrorState
          message={listError ?? copy.loadError}
          onRetry={() => setReloadTick((n) => n + 1)}
        />
      </SettingBlock>
    );
  }

  const modalityWords = copy.modalities;
  const totalPages = Math.max(Math.ceil(data.total / data.pageSize), 1);
  const columns: DataTableColumn<TestRow>[] = [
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
      id: 'category',
      header: copy.columns.category,
      cell: (r) => (
        <Badge variant={r.category === 'RADIOLOGY' ? 'info' : 'neutral'}>
          {wordFor(copy.categories, r.category)}
        </Badge>
      ),
    },
    {
      id: 'modality',
      header: copy.columns.modality,
      hideOnPhone: true,
      cell: (r) => (r.modality ? wordFor(modalityWords, r.modality) : copy.noModality),
    },
    {
      id: 'status',
      header: copy.columns.status,
      hideOnPhone: true,
      cell: (r) => (
        <Badge variant={r.active ? 'success' : 'neutral'}>
          {r.active ? copy.statusActive : copy.statusInactive}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: (r) => (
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
    },
  ];

  const filterItems = [
    { value: '', label: copy.filters.all ?? '' },
    ...data.categories.map((c) => ({ value: c, label: wordFor(copy.filters, c) })),
  ];

  return (
    <SettingBlock title={copy.title} description={copy.description}>
      <div className="cluster">
        <FilterTabs
          label={copy.filterLabel}
          items={filterItems}
          value={category}
          onChange={(value) => {
            setCategory(value as TestCategoryFilter);
            setPage(1);
          }}
        />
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
        <Button type="button" variant="outline" onClick={() => void findSuggestions()}>
          {copy.suggestionsFind}
        </Button>
      </div>

      {flash && !editing && !confirming ? (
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

      {suggestOpen ? (
        <section aria-label={copy.suggestionsTitle} className="section-stack">
          <h3 className="type-label-strong">{copy.suggestionsTitle}</h3>
          <p className="type-small text-muted-foreground">{copy.suggestionsHint}</p>
          {suggestions === null ? (
            <p role="status" className="type-label text-muted-foreground">
              {copy.loading}
            </p>
          ) : suggestions === 'error' ? (
            <Alert tone="danger">{copy.suggestionsLoadError}</Alert>
          ) : suggestions.length === 0 ? (
            <p className="type-label text-muted-foreground">{copy.suggestionsEmpty}</p>
          ) : (
            <>
              <ul className="section-stack">
                {suggestions.map((s) => (
                  <li key={s.id}>
                    <Checkbox
                      checked={ticked.has(s.id)}
                      onChange={(event) => toggleTick(s.id, event.target.checked)}
                      label={s.name}
                      hint={`${s.code} · ${copy.suggestionLooksLike.replace(
                        '{modality}',
                        wordFor(modalityWords, s.suggestedModality),
                      )}`}
                    />
                  </li>
                ))}
              </ul>
              <div className="cluster">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTicked(new Set(suggestions.map((s) => s.id)))}
                >
                  {copy.suggestionsSelectAll}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTicked(new Set())}
                >
                  {copy.suggestionsSelectNone}
                </Button>
                <span className="type-small text-muted-foreground">
                  {copy.suggestionsTickedCount.replace('{n}', String(ticked.size))}
                </span>
                <Button
                  type="button"
                  disabled={ticked.size === 0}
                  onClick={() => setConfirming(true)}
                >
                  {copy.suggestionsMove}
                </Button>
              </div>
            </>
          )}
          <div>
            <Button type="button" variant="outline" size="sm" onClick={() => setSuggestOpen(false)}>
              {copy.suggestionsHide}
            </Button>
          </div>
        </section>
      ) : null}

      {data.items.length === 0 ? (
        <p className="type-label text-muted-foreground">
          {q || category ? copy.empty : copy.emptyAll}
        </p>
      ) : (
        <div aria-busy={loading || undefined}>
          <DataTable<TestRow>
            ariaLabel={copy.title}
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

      {editing ? (
        <Modal
          narrow
          title={copy.editTitle.replace('{name}', editing.name)}
          onClose={() => setEditing(null)}
        >
          <form className="section-stack" noValidate onSubmit={(event) => void onSave(event)}>
            {dialogError ? <Alert tone="danger">{dialogError}</Alert> : null}
            <fieldset disabled={saving} className="section-stack">
              <SelectField
                label={copy.categoryLabel}
                value={draftCategory}
                onChange={(event) => {
                  setDraftCategory(event.target.value as TestCategory);
                  setDialogError(null);
                }}
              >
                {data.categories.map((c) => (
                  <option key={c} value={c}>
                    {wordFor(copy.categories, c)}
                  </option>
                ))}
              </SelectField>
              {draftCategory === 'RADIOLOGY' ? (
                <SelectField
                  label={copy.modalityLabel}
                  value={draftModality}
                  onChange={(event) => setDraftModality(event.target.value)}
                >
                  <option value="">{copy.modalityChoose}</option>
                  {data.modalities.map((m) => (
                    <option key={m} value={m}>
                      {wordFor(modalityWords, m)}
                    </option>
                  ))}
                </SelectField>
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

      {confirming ? (
        <ConfirmDialog
          title={copy.confirmTitle}
          confirmLabel={copy.confirmMove}
          cancelLabel={copy.cancel}
          busy={moving}
          onConfirm={() => void moveTicked()}
          onCancel={() => setConfirming(false)}
        >
          {copy.confirmBody.replace('{n}', String(ticked.size))}
        </ConfirmDialog>
      ) : null}
    </SettingBlock>
  );
}
