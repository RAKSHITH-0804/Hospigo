'use client';

import { ChevronsUpDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { FieldShell, fieldControlClass } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';

export type SearchOption = {
  value: string;
  /** What the row and the closed box say. */
  label: string;
  /** What typing looks in; the label when not given. */
  search?: string;
  /** A heading over the rows that share it. Options of one group sit together. */
  group?: string;
};

/** Every typed word somewhere in the text, in any order and any case. */
function matches(option: SearchOption, typed: string): boolean {
  const text = (option.search ?? option.label).toLowerCase();
  return typed
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/**
 * A list you can type into: typing narrows it, the arrow keys and Enter (or a tap) pick. Only a picked
 * row is ever the value: while something else is typed there is no value, so nothing unpicked is saved.
 */
export function SearchSelect({
  label,
  value,
  options,
  onChange,
  onSearch,
  error,
  placeholder,
  disabled,
}: {
  label: string;
  /** The picked option, "" when none. */
  value: string;
  options: readonly SearchOption[];
  onChange: (value: string) => void;
  /** What is being typed, for a caller that looks more rows up. */
  onSearch?: (typed: string) => void;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  // select the box's words after the next render, so new typing replaces them
  const reselect = useRef(false);
  const [open, setOpen] = useState(false);
  // null: nothing typed since the last pick, so the box shows the picked row
  const [typed, setTyped] = useState<string | null>(null);
  // the lit row is remembered by its value: rows may arrive or move while the list is up
  const [lit, setLit] = useState('');

  const chosen = options.find((o) => o.value === value);
  const shown = typed?.trim() ? options.filter((o) => matches(o, typed.trim())) : options;
  const at = Math.max(
    shown.findIndex((o) => o.value === lit),
    0,
  );
  const light = (index: number) => setLit(shown[index]?.value ?? '');

  useEffect(() => {
    if (open) activeRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open, at]);

  // a value set from outside (the form was emptied after saving) replaces anything half typed
  useEffect(() => {
    if (value) setTyped(null);
  }, [value]);

  useEffect(() => {
    if (!reselect.current) return;
    reselect.current = false;
    if (document.activeElement === inputRef.current) inputRef.current?.select();
  });

  function show() {
    if (disabled || open) return;
    setLit(value);
    setOpen(true);
    // the on-screen keyboard takes the lower half: bring the box up so its rows stay in view
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      rootRef.current?.scrollIntoView?.({ block: 'start' });
    }
  }

  function pick(option: SearchOption) {
    reselect.current = true;
    setTyped(null);
    setOpen(false);
    if (option.value !== value) onChange(option.value);
  }

  function type(text: string) {
    setTyped(text);
    setLit('');
    setOpen(true);
    // what was picked no longer matches the box
    if (value !== '') onChange('');
    onSearch?.(text);
  }

  /** Leaving: a row's full name typed out counts as picking it; anything else is dropped. */
  function leave() {
    setOpen(false);
    if (typed === null) return;
    const whole = typed.trim().toLowerCase();
    const exact = options.filter((o) => (o.search ?? o.label).toLowerCase() === whole);
    if (exact.length === 1) pick(exact[0]!);
    else setTyped(null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step) {
      event.preventDefault();
      if (!open) show();
      else if (shown.length) light((at + step + shown.length) % shown.length);
      return;
    }
    if (!open) return;
    if (event.key === 'Enter') {
      // Enter picks; it must not send the form while the list is up
      event.preventDefault();
      if (shown[at]) pick(shown[at]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      reselect.current = true;
      setOpen(false);
      setTyped(null);
    }
    // Tab only leaves: a row is picked with Enter, a tap or its whole name (see leave)
  }

  function onBlur(event: FocusEvent<HTMLDivElement>) {
    if (!rootRef.current?.contains(event.relatedTarget as Node | null)) leave();
  }

  // the rows under their headings, each keeping its place in the whole list for the arrow keys
  const groups: Array<{ name: string; rows: Array<{ option: SearchOption; index: number }> }> = [];
  shown.forEach((option, index) => {
    const name = option.group ?? '';
    const last = groups.at(-1);
    if (last && last.name === name) last.rows.push({ option, index });
    else groups.push({ name, rows: [{ option, index }] });
  });

  return (
    <FieldShell label={label} htmlFor={id} error={error}>
      <div ref={rootRef} className="search-select" onBlur={onBlur}>
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && shown[at] ? `${id}-${at}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          disabled={disabled}
          placeholder={placeholder}
          value={typed ?? chosen?.label ?? ''}
          // a label longer than the box can still be read whole
          title={typed === null ? chosen?.label : undefined}
          onChange={(e) => type(e.target.value)}
          // focus alone does not open: the list would cover the message under the box
          onFocus={(e) => e.target.select()}
          onClick={(e) => {
            if (typed === null) e.currentTarget.select();
            show();
          }}
          onKeyDown={onKeyDown}
          className={cn(
            fieldControlClass,
            // room for the mark, so a long name never runs under it
            'search-select-input pe-[calc(var(--size-icon-menu)+var(--space-3)*2)]',
            error ? 'border-destructive' : 'border-[var(--input-border)]',
          )}
        />
        <ChevronsUpDown aria-hidden="true" className="search-select-mark" />
        {open ? (
          // the focus stays in the box while a row is tapped or the list is dragged
          <div
            className="search-select-popup"
            // a scrolling box must not become a Tab stop of its own
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div id={listId} role="listbox" aria-label={label}>
              {groups.map((group, g) => (
                <div
                  key={group.name}
                  role="group"
                  aria-labelledby={group.name ? `${id}-g${g}` : undefined}
                >
                  {group.name ? (
                    <div id={`${id}-g${g}`} role="presentation" className="search-select-head">
                      {group.name}
                    </div>
                  ) : null}
                  {group.rows.map(({ option, index }) => (
                    <div
                      key={option.value}
                      id={`${id}-${index}`}
                      ref={index === at ? activeRef : undefined}
                      role="option"
                      aria-selected={option.value === value}
                      data-active={index === at || undefined}
                      className="search-select-option"
                      onMouseMove={() => setLit(option.value)}
                      onClick={() => pick(option)}
                    >
                      {option.label}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            {shown.length === 0 ? (
              <p className="search-select-empty type-small">{staffCopy.searchSelect.noMatch}</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </FieldShell>
  );
}
