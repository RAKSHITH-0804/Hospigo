'use client';

import { Search, X } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
} from 'react';
import { NavIcon } from '@/components/shell/nav-icon';
import { makeOthersInert } from '@/components/ui/dialog-behavior';
import { WIDE_SCREEN_QUERY } from '@/config/layout';
import { patientsWebConfig } from '@/config/patients';
import {
  matchSearchPages,
  NO_SEARCH_SOURCES,
  type SearchPage,
  type SearchPageGroup,
  type SearchSources,
} from '@/config/search';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor } from '@/lib/patients/client';
import {
  RECORD_KINDS,
  recordKindsFor,
  recordMinLength,
  searchRecords,
  type RecordKind,
  type RecordResult,
} from '@/lib/search/record-search';
import { runWithLeaveGuard } from '@/lib/use-unsaved-guard';

const copy = staffCopy.search;
const PAGE_GROUPS: readonly SearchPageGroup[] = ['pages', 'settings', 'reports'];
const RECORD_ICONS: Record<RecordKind, string> = {
  patients: 'patients',
  bills: 'billing',
  testReceipts: 'investigations',
  medicines: 'pharmacy',
};

type Option = { key: string; title: string; detail?: string; href: string; icon?: string };
type Group = { key: RecordKind | SearchPageGroup; options: Option[] };
type Records = { query: string; results: Partial<Record<RecordKind, RecordResult>> };

const NO_RECORDS: Records = { query: '', results: {} };

/**
 * The search box of the top bar (Ctrl or Cmd with K): the pages, settings and reports of the person's own menu, and
 * the records they may read. On a narrow screen it is a button that opens a full-screen panel. What is typed and
 * found lives only while the box is open: nothing is stored, and closing or changing branch clears it.
 */
export function GlobalSearch({
  pages,
  sources = NO_SEARCH_SOURCES,
  scopeKey = null,
}: {
  pages: readonly SearchPage[];
  sources?: SearchSources;
  /** The branch these results belong to: a change drops them. */
  scopeKey?: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? '';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [records, setRecords] = useState<Records>(NO_RECORDS);
  const [chosen, setChosen] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [focusTick, setFocusTick] = useState(0);
  const [narrow, setNarrow] = useState(false);
  const [modKey, setModKey] = useState<string>(staffCopy.shell.sidebarShortcutCtrl);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  /** What had the focus before the search took it. */
  const openerRef = useRef<HTMLElement | null>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const id = useId();
  const listId = `${id}-list`;

  const reset = useCallback(() => {
    setOpen(false);
    setQuery('');
    setRecords(NO_RECORDS);
    setChosen(null);
    openerRef.current = null;
  }, []);

  function close() {
    const opener = openerRef.current;
    restoreRef.current =
      opener && opener.isConnected && opener !== document.body
        ? opener
        : narrow
          ? triggerRef.current
          : null;
    // the shortcut was used with nothing focused: give the focus back to the page
    if (!restoreRef.current && opener === document.body) inputRef.current?.blur();
    reset();
  }

  function openFrom(opener: Element | null) {
    if (!openerRef.current && opener instanceof HTMLElement && opener !== inputRef.current) {
      openerRef.current = opener;
    }
    setOpen(true);
  }

  useEffect(() => {
    reset();
  }, [pathname, scopeKey, reset]);

  useEffect(() => {
    if (typeof window.navigator.platform === 'string') {
      if (/Mac|iPhone|iPad|iPod/i.test(window.navigator.platform)) {
        setModKey(staffCopy.shell.sidebarShortcutCmd);
      }
    }
    if (typeof window.matchMedia !== 'function') return;
    const wide = window.matchMedia(WIDE_SCREEN_QUERY);
    setNarrow(!wide.matches);
    const onChange = (event: MediaQueryListEvent) => setNarrow(!event.matches);
    wide.addEventListener('change', onChange);
    return () => wide.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    function onShortcut(event: KeyboardEvent) {
      // browser autofill fires keydown events that carry no key
      if (typeof event.key !== 'string' || event.key.toLowerCase() !== 'k') return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      // a dialog is open over the page: the search stays behind it
      if (rootRef.current?.closest('[inert]')) return;
      event.preventDefault();
      const active = document.activeElement;
      if (!rootRef.current?.contains(active)) openFrom(active);
      else setOpen(true);
      setFocusTick((n) => n + 1);
    }
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);

  useEffect(() => {
    if (focusTick > 0) inputRef.current?.focus();
  }, [focusTick]);

  // On a narrow screen the open panel is a dialog: the page behind cannot be used or scrolled.
  useEffect(() => {
    if (!open || !narrow || !panelRef.current) return;
    const release = makeOthersInert(panelRef.current);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      release();
      document.body.style.overflow = overflow;
    };
  }, [open, narrow]);

  // declared after the effect above: the page behind is usable again before the focus goes back to it
  useEffect(() => {
    if (open) return;
    restoreRef.current?.focus();
    restoreRef.current = null;
  }, [open]);

  const text = query.trim();
  const wanted = useMemo(() => recordKindsFor(sources, text), [sources, text]);
  const wantedKey = wanted.join();
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;

  useEffect(() => {
    setRecords({ query: text, results: {} });
    if (!open || !wantedKey) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      for (const kind of wantedKey.split(',') as RecordKind[]) {
        void searchRecords(kind, sourcesRef.current, text, controller.signal).then((result) => {
          if (!result || controller.signal.aborted) return;
          setRecords((current) => ({
            query: text,
            results: { ...current.results, [kind]: result },
          }));
        });
      }
    }, patientsWebConfig.searchDebounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, text, wantedKey, sources.bills, scopeKey, retry]);

  // answers of an earlier text are never shown (so Enter cannot open a record that no longer matches)
  const results = records.query === text ? records.results : {};
  const matched = useMemo(() => matchSearchPages(pages, text), [pages, text]);

  const groups: Group[] = [
    ...RECORD_KINDS.map((kind): Group => {
      const result = wanted.includes(kind) ? results[kind] : undefined;
      return {
        key: kind,
        options: result?.ok
          ? result.hits.map((hit) => ({
              key: `${kind}-${hit.id}`,
              title: hit.title,
              detail: hit.detail,
              href: hit.href,
              icon: RECORD_ICONS[kind],
            }))
          : [],
      };
    }),
    ...PAGE_GROUPS.map((group): Group => ({
      key: group,
      options: matched[group].map((page, index) => ({
        key: `${group}-${index}`,
        title: page.label,
        detail: page.context,
        href: page.href,
        icon: page.icon,
      })),
    })),
  ].filter((g) => g.options.length > 0);

  const options = groups.flatMap((g) => g.options);
  const loading = wanted.some((kind) => !results[kind]);
  const failures = wanted.flatMap((kind) => {
    const result = results[kind];
    return result && !result.ok ? [{ kind, code: result.code }] : [];
  });
  // The highlight never jumps by itself: the first place (there at once), else the first record once every list has
  // answered. Records that arrive later go above without taking it, so Enter opens what the person saw.
  const firstPlace = options.find((o) => PAGE_GROUPS.some((g) => o.key.startsWith(`${g}-`)));
  const active =
    options.find((o) => o.key === chosen) ?? firstPlace ?? (loading ? undefined : options[0]);
  const optionId = (key: string) => `${id}-${key}`;
  const activeId = open && active ? optionId(active.key) : undefined;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  function choose(option: Option) {
    reset();
    inputRef.current?.blur();
    runWithLeaveGuard(() => router.push(option.href));
  }

  function move(step: number) {
    if (options.length === 0) return;
    const at = active ? options.indexOf(active) : step > 0 ? -1 : 0;
    setChosen(options[(at + step + options.length) % options.length]!.key);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (typeof event.key !== 'string' || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.target !== inputRef.current) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) setOpen(true);
      else move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (open && active) choose(active);
    }
  }

  function onBlur(event: FocusEvent<HTMLDivElement>) {
    // the narrow panel closes only by its button or Escape (putting the keyboard away also blurs)
    if (narrow) return;
    const next = event.relatedTarget;
    if (next && rootRef.current?.contains(next)) return;
    // the whole window lost the focus: the box is still the focused one when the person comes back
    if (!next && rootRef.current?.contains(document.activeElement)) return;
    reset();
  }

  function keepFocus(event: MouseEvent<HTMLDivElement>) {
    if (event.target !== inputRef.current) event.preventDefault();
  }

  const minimum = recordMinLength(sources);
  const tooShort = Boolean(text) && minimum !== null && text.length < minimum;
  const status = !text
    ? minimum === null
      ? copy.hintPages
      : copy.hintRecords
    : loading
      ? copy.loading
      : options.length > 0
        ? options.length === 1
          ? copy.oneResult
          : copy.resultCount.replace('{n}', String(options.length))
        : failures.length > 0 || tooShort
          ? ''
          : copy.noResults.replace('{query}', text);
  const dialog = open && narrow;

  return (
    <div
      ref={rootRef}
      className="gsearch no-print"
      data-open={open}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      <button
        ref={triggerRef}
        type="button"
        className="gsearch-trigger"
        aria-label={copy.open}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => {
          openFrom(event.currentTarget);
          setFocusTick((n) => n + 1);
        }}
      >
        <Search aria-hidden="true" className="gsearch-icon" />
        {/* on a phone the button looks like the box it opens */}
        <span className="gsearch-trigger-text" aria-hidden="true">
          {copy.placeholder}
        </span>
        <span className="gsearch-trigger-kbd" aria-hidden="true">
          {modKey} {copy.shortcutKey}
        </span>
      </button>
      <div
        ref={panelRef}
        className="gsearch-panel"
        role={dialog ? 'dialog' : 'search'}
        aria-modal={dialog || undefined}
        aria-label={copy.label}
        onMouseDown={keepFocus}
      >
        <div className="gsearch-field">
          <Search aria-hidden="true" className="gsearch-icon" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            className="gsearch-input"
            aria-label={copy.label}
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder={copy.placeholder}
            value={query}
            maxLength={patientsWebConfig.searchMaxLength}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            onFocus={(event) => openFrom(event.relatedTarget)}
            onClick={() => setOpen(true)}
            onChange={(event) => {
              setOpen(true);
              setChosen(null);
              setQuery(event.target.value);
            }}
          />
          <kbd className="gsearch-kbd" aria-hidden="true">
            {modKey} {copy.shortcutKey}
          </kbd>
          <button type="button" className="gsearch-close" aria-label={copy.close} onClick={close}>
            <X aria-hidden="true" className="gsearch-icon" />
          </button>
        </div>
        <div className="gsearch-results" hidden={!open}>
          <p role="status" className="gsearch-status">
            {open ? status : ''}
          </p>
          {tooShort ? (
            <p className="gsearch-status">{copy.minLength.replace('{n}', String(minimum))}</p>
          ) : null}
          {/* named only while open: a closed list must not answer to its label */}
          <div role="listbox" id={listId} aria-label={open ? copy.resultsLabel : undefined}>
            {open
              ? groups.map((group) => (
                  <div
                    key={group.key}
                    role="group"
                    aria-labelledby={`${id}-${group.key}-title`}
                    className="gsearch-group"
                  >
                    <p
                      id={`${id}-${group.key}-title`}
                      role="presentation"
                      className="gsearch-title"
                    >
                      {copy.groups[group.key]}
                    </p>
                    {group.options.map((option) => (
                      <div
                        key={option.key}
                        id={optionId(option.key)}
                        role="option"
                        aria-selected={option === active}
                        className="gsearch-option"
                        onClick={() => choose(option)}
                        onMouseMove={() => setChosen(option.key)}
                      >
                        <span className="gsearch-option-icon">
                          <NavIcon name={option.icon} />
                        </span>
                        <span className="gsearch-option-text">
                          <span className="gsearch-option-title">{option.title}</span>
                          {option.detail ? (
                            <span className="gsearch-option-detail">{option.detail}</span>
                          ) : null}
                        </span>
                      </div>
                    ))}
                  </div>
                ))
              : null}
          </div>
          {open && failures.length > 0 ? (
            <div role="alert" className="gsearch-failures">
              {failures.map((f) => (
                <p key={f.kind}>
                  {copy.failed
                    .replace('{group}', copy.groups[f.kind])
                    .replace('{reason}', errorMessageFor(f.code))}
                </p>
              ))}
              <button
                type="button"
                className="gsearch-retry"
                onClick={() => {
                  setRetry((n) => n + 1);
                  inputRef.current?.focus();
                }}
              >
                {copy.retry}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
