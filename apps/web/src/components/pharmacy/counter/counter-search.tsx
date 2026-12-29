'use client';

import { Pill, Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { SearchBox } from '@/components/ui/search-box';
import { staffCopy } from '@/config/staff-copy';
import { formatPaise } from '@/config/money';
import { billingGet } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { MISSING_GST_HREF } from '@/lib/pharmacy/tab-link';
import type { CounterMedicine } from '@/lib/pharmacy/counter-types';

const copy = staffCopy.pharmacy.billing.counter.search;
const MIN_CHARS = 2;
const WAIT_MS = 250;

/**
 * The medicine search of the counter: name, code or a scanned code (a scanner types the code and presses Enter).
 * Answers of an older keystroke are dropped; Enter adds the exact code match, else the first medicine that can be sold.
 */
export function CounterSearch({
  onPick,
  disabled,
  canSetGst = false,
}: {
  onPick: (medicine: CounterMedicine) => void;
  disabled?: boolean;
  /** May set a GST rate (the link to the Medicines list is offered); others are told to ask the admin. */
  canSetGst?: boolean;
}) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<CounterMedicine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [blocked, setBlocked] = useState<CounterMedicine | null>(null);
  const listId = useId();
  const hintId = useId();
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < MIN_CHARS) {
      setItems(null);
      setError(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      void billingGet<{ items: CounterMedicine[] }>(
        'counter/medicines',
        { q: term },
        controller.signal,
      ).then((res) => {
        if (controller.signal.aborted) return;
        setLoading(false);
        if (!res.ok) {
          setError(billingErrorMessage(res));
          return;
        }
        setError(null);
        setItems(res.data.items);
      });
    }, WAIT_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  /** A medicine that cannot be sold says why instead of doing nothing. */
  function refuse(m: CounterMedicine) {
    setBlocked(m);
  }

  function pick(m: CounterMedicine) {
    setBlocked(null);
    onPick(m);
    setQ('');
    setItems(null);
    boxRef.current?.querySelector('input')?.focus();
  }

  function onEnter() {
    if (!items) return;
    const term = q.trim().toLowerCase();
    const exact = items.find((m) => m.code.toLowerCase() === term && m.canSell);
    const first = exact ?? items.find((m) => m.canSell);
    if (first) pick(first);
    else if (items[0]) refuse(items[0]);
  }

  return (
    <div className="pb-search" ref={boxRef}>
      <SearchBox
        label={copy.label}
        placeholder={copy.placeholder}
        title={copy.hint}
        value={q}
        disabled={disabled}
        autoFocus
        autoComplete="off"
        aria-controls={listId}
        aria-describedby={hintId}
        data-testid="pb-search"
        onChange={(e) => {
          setQ(e.target.value);
          setBlocked(null);
        }}
        onKeyDown={(e) => {
          if (typeof e.key !== 'string') return;
          if (e.key === 'Enter') {
            e.preventDefault();
            onEnter();
          } else if (e.key === 'Escape') {
            setQ('');
          }
        }}
      />
      <p id={hintId} className="sr-only">
        {copy.hint}
      </p>
      {blocked ? (
        <p role="alert" className="type-small text-destructive" data-testid="pb-blocked">
          {(copy.blocked[blocked.blockedReason ?? 'OUT_OF_STOCK'] ?? '').replace(
            '{name}',
            blocked.name,
          )}{' '}
          {blocked.blockedReason === 'GST_NOT_SET' ? (
            canSetGst ? (
              <Link href={MISSING_GST_HREF} className="underline">
                {copy.setGst}
              </Link>
            ) : (
              copy.askAdmin
            )
          ) : null}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="type-small text-destructive">
          {error}
        </p>
      ) : null}
      {q.trim().length >= MIN_CHARS ? (
        <ul id={listId} className="pb-results" aria-label={copy.label} data-testid="pb-results">
          {loading && !items ? (
            <li className="pb-result-note type-small text-muted-foreground">{copy.searching}</li>
          ) : null}
          {items && items.length === 0 ? (
            <li className="pb-result-note type-small text-muted-foreground">{copy.empty}</li>
          ) : null}
          {(items ?? []).map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="pb-result"
                aria-disabled={!m.canSell}
                data-blocked={m.canSell ? undefined : 'true'}
                onClick={() => (m.canSell ? pick(m) : refuse(m))}
                data-testid="pb-result"
              >
                <span className="ui-tone-tile tone-blue pb-result-icon" aria-hidden="true">
                  <Pill />
                </span>
                <span className="pb-result-name">{m.name}</span>
                <span className="pb-result-meta type-small">
                  {m.code}
                  {m.manufacturer ? ` · ${m.manufacturer}` : ''}
                  {m.mrpPerPackPaise !== null
                    ? ` · ${copy.mrp.replace('{price}', formatPaise(m.mrpPerPackPaise))}`
                    : ''}
                </span>
                <span className="pb-result-badges">
                  {m.sellableUnits > 0 ? (
                    <Badge variant="info">
                      {copy.stock.replace('{n}', String(m.sellableUnits))}
                    </Badge>
                  ) : (
                    <Badge variant="neutral">{copy.outOfStock}</Badge>
                  )}
                  {!m.gstSet ? <Badge variant="neutral">{copy.gstNotSet}</Badge> : null}
                  {m.schedule === 'H1' || m.schedule === 'NARCOTIC' ? (
                    <Badge variant="navy">
                      {copy.schedule.replace('{s}', m.schedule === 'H1' ? 'H1' : 'X')}
                    </Badge>
                  ) : null}
                </span>
                {/* the whole row is the button; this is the look of it */}
                <span className="pb-result-add" aria-hidden="true">
                  <Plus />
                  {copy.add}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
