'use client';

import { FlaskConical, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { EmptyState } from '@/components/states/empty-state';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { searchTests } from '@/lib/opd/tests-client';
import { canRemoveChip, statusKind, type TestChip } from '@/lib/opd/tests-draft';
import { orderStatusText } from '@/lib/opd/tests-labels';
import type { TestItem } from '@/lib/opd/tests-types';
import { ABORTED_CODE } from '@/lib/patients/client';

const copy = staffCopy.opd.tests.doctor;
const scanCopy = staffCopy.radiology.consult;

/** The small word after a scan ("Scan · X-ray"); nothing for a lab test. */
function scanTag(item: { category?: string; modality?: string | null }): string | null {
  if (item.category !== 'RADIOLOGY') return null;
  const kind = item.modality ? staffCopy.radiology.modalities[item.modality] : undefined;
  return kind ? `${scanCopy.scanTag} · ${kind}` : scanCopy.scanTag;
}

export type TestsSearchSettings = { minChars: number; debounceMs: number; limit: number };

type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; hits: TestItem[] };

/**
 * The doctor's Tests box: the tests chosen for this visit as chips (a test that is still only
 * ordered can be taken off; a billed or declined one stays) and a search over the hospital's tests
 * list. No prices are shown. The list is saved together with the note by the consultation screen.
 */
export function TestsBox({
  chips,
  onAdd,
  onRemove,
  readOnly,
  search,
}: {
  chips: TestChip[];
  onAdd: (test: TestItem) => void;
  onRemove: (chargeItemId: string) => void;
  readOnly: boolean;
  search: TestsSearchSettings;
}) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<SearchState>({ status: 'idle' });

  useEffect(() => {
    const text = query.trim();
    if (readOnly || text.length < search.minChars) {
      setState({ status: 'idle' });
      return;
    }
    const controller = new AbortController();
    setState({ status: 'loading' });
    const timer = setTimeout(() => {
      void searchTests(text, search.limit, controller.signal).then((result) => {
        if (controller.signal.aborted || (!result.ok && result.code === ABORTED_CODE)) {
          return;
        }
        setState(result.ok ? { status: 'ready', hits: result.data.items } : { status: 'error' });
      });
    }, search.debounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, readOnly, search.minChars, search.debounceMs, search.limit]);

  const chosen = new Set(chips.map((c) => c.chargeItemId));
  const hits = state.status === 'ready' ? state.hits.filter((h) => !chosen.has(h.id)) : [];

  return (
    <section className="flex flex-col gap-[var(--space-2)]" aria-label={copy.heading}>
      <h3 className="type-label-strong">{copy.heading}</h3>
      {chips.length === 0 ? (
        <EmptyState compact tone="violet" icon={<FlaskConical />} title={copy.empty} />
      ) : (
        <ul className="flex flex-wrap gap-[var(--space-2)]" aria-label={copy.heading}>
          {chips.map((chip) => (
            <li key={chip.chargeItemId} className="flex items-center gap-[var(--space-2)]">
              <Badge variant={statusKind(chip.status) === 'ordered' ? 'info' : 'neutral'}>
                {chip.name}
                {scanTag(chip) ? ` · ${scanTag(chip)}` : ''} ·{' '}
                {orderStatusText(chip.status, chip.notTakenReason)}
                {!readOnly && canRemoveChip(chip) ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="tests-chip-remove"
                    aria-label={fill(copy.removeLabel, { name: chip.name })}
                    onClick={() => onRemove(chip.chargeItemId)}
                  >
                    <X aria-hidden="true" />
                  </Button>
                ) : null}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {readOnly ? null : (
        <div className="relative flex flex-col gap-[var(--space-2)]">
          {/* a plain block, so the list of matches opens under the box and never over it */}
          <div className="relative">
            <InputField
              id="tests-search"
              hideLabel
              label={copy.searchLabel}
              placeholder={copy.searchPlaceholder}
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {state.status === 'error' ? (
              <p role="alert" className="type-small text-destructive">
                {copy.searchError}
              </p>
            ) : null}
            {state.status === 'ready' && hits.length === 0 ? (
              <p className="type-small text-muted-foreground">{copy.searchNone}</p>
            ) : null}
            {hits.length > 0 ? (
              <ul className="rx-hits" aria-label={copy.searchLabel}>
                {hits.map((hit) => (
                  <li key={hit.id}>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        onAdd(hit);
                        setQuery('');
                      }}
                    >
                      {hit.name}
                      {scanTag(hit) ? ` · ${scanTag(hit)}` : ''}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <p className="type-small text-muted-foreground">{copy.paidHint}</p>
        </div>
      )}
    </section>
  );
}
