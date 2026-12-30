'use client';

import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Button } from '@/components/ui/button';
import { fieldControlClass } from '@/components/ui/field';
import { patientsWebConfig } from '@/config/patients';
import { staffCopy } from '@/config/staff-copy';
import {
  addDays,
  formatTypedDay,
  isWithin,
  hospitalTodayIso,
  monthGrid,
  parseIsoDay,
  parseTypedDay,
  shiftMonth,
  weekdayOrder,
  type CalendarCell,
} from '@/lib/dates/calendar';
import { cn } from '@/lib/utils';

const copy = staffCopy.calendar;
const SUNDAY_2026_11_01 = Date.UTC(2026, 10, 1);

function format(iso: string, options: Intl.DateTimeFormatOptions, locale: string): string {
  const date = parseIsoDay(iso);
  return date ? new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(date) : '';
}

/** "December 2026" above a month grid. */
export function calendarTitle(view: { year: number; month0: number }, locale: string): string {
  return format(
    `${view.year}-${String(view.month0 + 1).padStart(2, '0')}-01`,
    { month: 'long', year: 'numeric' },
    locale,
  );
}

/**
 * The days of one month, shared with the date and time picker. With `focusDay` only that day is in
 * the Tab order and `onDayKeyDown` moves between days (arrow keys).
 */
export function CalendarGrid({
  cells,
  weekStart,
  today,
  value,
  min,
  max,
  locale,
  onPick,
  focusDay,
  onDayKeyDown,
}: {
  cells: CalendarCell[];
  weekStart: number;
  today: string;
  value: string;
  min?: string;
  max?: string;
  locale: string;
  onPick: (iso: string) => void;
  focusDay?: string;
  onDayKeyDown?: (event: ReactKeyboardEvent<HTMLButtonElement>, iso: string) => void;
}) {
  return (
    <table className="calendar-table">
      <thead>
        <tr>
          {weekdayOrder(weekStart).map((w) => (
            <th key={w} scope="col" className="calendar-weekday">
              {new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
                new Date(SUNDAY_2026_11_01 + w * 86_400_000),
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: cells.length / 7 }, (_, week) => (
          <tr key={week}>
            {cells.slice(week * 7, week * 7 + 7).map((cell) => (
              <td key={cell.iso}>
                <button
                  type="button"
                  data-day={cell.iso}
                  className={cn(
                    'calendar-day',
                    cell.inMonth ? '' : 'calendar-day-outside',
                    cell.iso === today ? 'calendar-day-today' : '',
                  )}
                  tabIndex={focusDay === undefined || cell.iso === focusDay ? undefined : -1}
                  aria-label={format(
                    cell.iso,
                    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
                    locale,
                  )}
                  aria-pressed={cell.iso === value}
                  disabled={!isWithin(cell.iso, min, max)}
                  onClick={() => onPick(cell.iso)}
                  onKeyDown={onDayKeyDown ? (e) => onDayKeyDown(e, cell.iso) : undefined}
                >
                  {cell.day}
                </button>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * A calendar to pick one day: month grid with previous/next, today marked, quick picks (tomorrow,
 * in 3 days, ...), clear. Days outside min/max cannot be picked. The value is "YYYY-MM-DD" or ""
 * (never a time). Closes with Escape, a click outside, or after a pick.
 */
export function DatePicker({
  label,
  value,
  onChange,
  min,
  max,
  weekStart,
  quickDays,
  quickPicks,
  todayIso,
  disabled,
  jump = false,
  hideLabel = false,
  /** Allow typing dd-mm-yyyy / dd/mm/yyyy; calendar stays available. */
  typed = false,
  typedError,
  locale = patientsWebConfig.dateLocale,
}: {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  weekStart: number;
  quickDays: readonly number[];
  /** Quick picks with their own words, in days from today (0 today, -1 yesterday). They replace `quickDays`. */
  quickPicks?: ReadonlyArray<{ label: string; days: number }>;
  /** Today as the hospital counts it (a time zone may differ from the browser's). */
  todayIso?: string;
  disabled?: boolean;
  /** Month and year dropdowns in the header (for a birth date: 1962 is two clicks away). */
  jump?: boolean;
  hideLabel?: boolean;
  typed?: boolean;
  /** Typed-mode validation message from the parent (shown under the field). */
  typedError?: string;
  locale?: string;
}) {
  const fieldId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const [typedText, setTypedText] = useState(() => (value ? formatTypedDay(value) : ''));
  const [localTypedError, setLocalTypedError] = useState<string | null>(null);
  const today = useMemo(() => todayIso ?? hospitalTodayIso(), [open, todayIso]);
  const startDay = parseIsoDay(value) ?? parseIsoDay(min ?? today) ?? parseIsoDay(today)!;
  const [view, setView] = useState({
    year: startDay.getUTCFullYear(),
    month0: startDay.getUTCMonth(),
  });

  useEffect(() => {
    setTypedText(value ? formatTypedDay(value) : '');
    if (value) {
      setLocalTypedError(null);
    }
  }, [value]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (typeof event.key !== 'string') return;
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointer = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [open]);

  function toggle() {
    if (!open) {
      // the box is placed against the window, so no card or page edge can cut it off
      const rect = triggerRef.current?.getBoundingClientRect();
      if (rect) {
        const width = Math.min(340, window.innerWidth - 16);
        const height = 420;
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
        const below = rect.bottom + 4;
        const top =
          below + height > window.innerHeight
            ? Math.max(8, window.innerHeight - height - 8)
            : below;
        setPlace({ top, left });
      }
      const base = parseIsoDay(value) ?? parseIsoDay(min && min > today ? min : today)!;
      setView({ year: base.getUTCFullYear(), month0: base.getUTCMonth() });
    }
    setOpen((o) => !o);
  }

  function pick(iso: string) {
    onChange(iso);
    setTypedText(iso ? formatTypedDay(iso) : '');
    setLocalTypedError(null);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function commitTyped(raw: string) {
    const trimmed = raw.trim();
    if (trimmed === '') {
      setLocalTypedError(null);
      onChange('');
      return;
    }
    const iso = parseTypedDay(trimmed, max, min);
    if (!iso) {
      const looksLikeDate = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(trimmed);
      const future =
        looksLikeDate &&
        (() => {
          const withoutMax = parseTypedDay(trimmed, undefined, min);
          return withoutMax !== null && max !== undefined && withoutMax > max;
        })();
      setLocalTypedError(future ? copy.typedFuture : copy.typedInvalid);
      return;
    }
    setLocalTypedError(null);
    onChange(iso);
  }

  const cells = monthGrid(view.year, view.month0, weekStart);
  const monthTitle = calendarTitle(view, locale);
  const shown = value
    ? format(value, { day: '2-digit', month: 'short', year: 'numeric' }, locale)
    : copy.placeholder;

  const shownError = typedError || localTypedError;

  return (
    <div ref={rootRef} className="relative flex flex-col gap-[var(--space-1)]">
      <label htmlFor={fieldId} className={hideLabel ? 'sr-only' : 'type-label'}>
        {label}
      </label>
      {typed ? (
        <div className="flex gap-[var(--space-1)]">
          <input
            id={fieldId}
            type="text"
            inputMode="numeric"
            disabled={disabled}
            placeholder={copy.typedPlaceholder}
            aria-describedby={shownError ? `${fieldId}-err` : undefined}
            aria-invalid={shownError ? true : undefined}
            value={typedText}
            onChange={(e) => {
              setTypedText(e.target.value);
              setLocalTypedError(null);
            }}
            onBlur={() => commitTyped(typedText)}
            onKeyDown={(e) => {
              if (typeof e.key !== 'string') return;
              if (e.key === 'Enter') {
                e.preventDefault();
                commitTyped(typedText);
              }
            }}
            className={cn(
              fieldControlClass,
              'min-w-0 flex-1 border-[var(--input-border)]',
              shownError ? 'border-destructive' : '',
            )}
          />
          <button
            ref={triggerRef}
            type="button"
            disabled={disabled}
            aria-label={copy.openCalendar}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={toggle}
            className={cn(
              fieldControlClass,
              'inline-flex w-auto shrink-0 items-center justify-center px-[var(--space-2)]',
            )}
          >
            <CalendarDays aria-hidden="true" className="size-[var(--size-icon-menu)]" />
          </button>
        </div>
      ) : (
        <button
          ref={triggerRef}
          id={fieldId}
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={toggle}
          className={cn(
            fieldControlClass,
            'inline-flex items-center justify-between gap-[var(--space-2)] border-[var(--input-border)] text-left',
            value ? '' : 'text-muted-foreground',
          )}
        >
          {shown}
          <CalendarDays aria-hidden="true" className="size-[var(--size-icon-menu)] shrink-0" />
        </button>
      )}
      {typed && !shownError ? (
        <p className="type-small text-muted-foreground">{copy.typedHint}</p>
      ) : null}
      {shownError ? (
        <p id={`${fieldId}-err`} role="alert" className="type-small text-destructive">
          {shownError}
        </p>
      ) : null}
      {open ? (
        <div
          role="dialog"
          aria-label={copy.dialogTitle}
          className="calendar-popover calendar-popover-fixed"
          style={place ? { top: place.top, left: place.left } : undefined}
        >
          <div className="flex items-center justify-between gap-[var(--space-2)]">
            <Button
              type="button"
              variant="outline"
              aria-label={copy.previousMonth}
              onClick={() => setView((v) => shiftMonth(v.year, v.month0, -1))}
            >
              <ChevronLeft aria-hidden="true" className="size-[var(--size-icon-menu)]" />
            </Button>
            {jump ? (
              <div className="flex items-center gap-[var(--space-1)]">
                <select
                  aria-label={copy.monthSelect}
                  className="calendar-select"
                  value={view.month0}
                  onChange={(e) => setView((v) => ({ ...v, month0: Number(e.target.value) }))}
                >
                  {Array.from({ length: 12 }, (_, m) => (
                    <option key={m} value={m}>
                      {new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(
                        new Date(Date.UTC(2026, m, 1)),
                      )}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={copy.yearSelect}
                  className="calendar-select"
                  value={view.year}
                  onChange={(e) => setView((v) => ({ ...v, year: Number(e.target.value) }))}
                >
                  {Array.from(
                    {
                      length:
                        (parseIsoDay(max ?? today)?.getUTCFullYear() ?? view.year) -
                        (parseIsoDay(min ?? '')?.getUTCFullYear() ??
                          (parseIsoDay(max ?? today)?.getUTCFullYear() ?? view.year) -
                            patientsWebConfig.ageMax) +
                        1,
                    },
                    (_, i) => (parseIsoDay(max ?? today)?.getUTCFullYear() ?? view.year) - i,
                  ).map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p role="status" className="type-label-strong">
                {monthTitle}
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              aria-label={copy.nextMonth}
              onClick={() => setView((v) => shiftMonth(v.year, v.month0, 1))}
            >
              <ChevronRight aria-hidden="true" className="size-[var(--size-icon-menu)]" />
            </Button>
          </div>
          <CalendarGrid
            cells={cells}
            weekStart={weekStart}
            today={today}
            value={value}
            min={min}
            max={max}
            locale={locale}
            onPick={pick}
          />
          <div
            role="group"
            aria-label={copy.quickHeading}
            className="flex flex-wrap gap-[var(--space-1)]"
          >
            {(
              quickPicks ??
              quickDays.map((days) => ({
                days,
                label:
                  days === 1 ? copy.quickTomorrow : copy.quickDays.replace('{n}', String(days)),
              }))
            ).map(({ days, label }) => {
              const iso = addDays(today, days);
              return (
                <Button
                  key={`${days}-${label}`}
                  type="button"
                  variant="outline"
                  disabled={!isWithin(iso, min, max)}
                  onClick={() => pick(iso)}
                >
                  {label}
                </Button>
              );
            })}
          </div>
          <div className="flex justify-between gap-[var(--space-2)]">
            <Button
              type="button"
              variant="outline"
              disabled={value === ''}
              onClick={() => pick('')}
            >
              {copy.clear}
            </Button>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {copy.close}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
