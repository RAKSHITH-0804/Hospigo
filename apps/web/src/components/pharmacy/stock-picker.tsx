'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { InputField } from '@/components/ui/field';
import { staffScreenConfig } from '@/config/settings';

/**
 * A small search-and-choose box (suppliers, medicines): type, wait a moment, pick one of the answers.
 * The search function asks the API; this component only keeps the text, the answers and the pause.
 */
export function StockPicker<T extends { id: string }>({
  label,
  placeholder,
  noneText,
  search,
  render,
  onPick,
}: {
  label: string;
  placeholder: string;
  noneText: string;
  search: (q: string) => Promise<T[]>;
  render: (item: T) => ReactNode;
  onPick: (item: T) => void;
}) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<T[] | null>(null);

  useEffect(() => {
    if (q.trim() === '') {
      setItems(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      void search(q.trim()).then((found) => {
        if (live) setItems(found);
      });
    }, staffScreenConfig.searchDebounceMs);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // `search` is a stable closure of the caller; the text is the only trigger.
  }, [q]);

  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <InputField
        label={label}
        placeholder={placeholder}
        value={q}
        maxLength={60}
        autoComplete="off"
        onChange={(event) => setQ(event.target.value)}
      />
      {items === null ? null : items.length === 0 ? (
        <p className="type-small text-muted-foreground">{noneText}</p>
      ) : (
        <ul className="flex flex-col gap-[var(--space-1)]">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="w-full rounded-[var(--radius-control)] border border-border px-[var(--space-3)] py-[var(--space-2)] text-left type-label hover:bg-accent"
                onClick={() => onPick(item)}
              >
                {render(item)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
