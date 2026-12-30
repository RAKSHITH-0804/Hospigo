'use client';

import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';
import { Button } from '@/components/ui/button';
import { CalendarGrid, calendarTitle } from '@/components/ui/date-picker';
import { FieldShell, fieldControlClass } from '@/components/ui/field';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';
import {
  addDays,
  isWithin,
  monthGrid,
  parseIsoDay,
  parseTypedDay,
  shiftMonth,
} from '@/lib/dates/calendar';
import {
  addMonths,
  clampDay,
  formatTyped,
  joinValue,
  parseTyped,
  splitValue,
  two,
  type Clock,
} from '@/lib/dates/date-time';
import { dateLocale, hospitalNowLocal } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

const copy = staffCopy.calendar;
const names = { am: copy.am, pm: copy.pm };

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const PERIODS = [0, 1];

type Part = 'hour' | 'minute' | 'period';

/** One column of the time: a single-choice list, moved with the arrow keys, Home and End. */
function TimeList({
  part,
  label,
  options,
  selected,
  text,
  onPick,
}: {
  part: Part;
  label: string;
  options: readonly number[];
  selected: number | null;
  text: (option: number) => string;
  onPick: (option: number) => void;
}) {
  const stop = selected ?? options[0];

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = options.length - 1;
    const to: Record<string, number> = {
      ArrowUp: index === 0 ? last : index - 1,
      ArrowDown: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    };
    const next = to[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onPick(options[next]!);
    const list = event.currentTarget.parentElement;
    list?.querySelector<HTMLElement>(`[data-option="${options[next]}"]`)?.focus();
  }

  return (
    <div role="listbox" aria-label={label} data-part={part} className="dtp-list">
      {options.map((option, index) => (
        <button
          key={option}
          type="button"
          role="option"
          data-option={option}
          aria-selected={option === selected}
          tabIndex={option === stop ? 0 : -1}
          className="dtp-option"
          onClick={() => onPick(option)}
          onKeyDown={(e) => onKeyDown(e, index)}
        >
          {text(option)}
        </button>
      ))}
    </div>
  );
}

/**
 * The one date box of the inpatient screens: type dd-mm-yyyy (with `withTime`, dd-mm-yyyy hh:mm) or
 * pick from the month grid and the hour, minute and AM or PM lists.
 *
 * `value` is "YYYY-MM-DD" or "YYYY-MM-DDThh:mm" on the hospital's clock, "" when there is none.
 * A half typed box gives "" with `invalid` true, so a form can tell it from an empty one.
 * A caller that empties its form changes the `key`, so half typed text does not stay behind.
 */
export function DateTimePicker({
  label,
  value,
  onChange,
  withTime = false,
  min,
  max,
  hint,
  error,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string, invalid: boolean) => void;
  withTime?: boolean;
  /** First and last day that may be picked ("YYYY-MM-DD"). */
  min?: string;
  max?: string;
  /** A short note under the box, read out with it. */
  hint?: string;
  error?: string;
  disabled?: boolean;
}) {
  const fieldId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(() => formatTyped(value, withTime, names));
  const [showWrong, setShowWrong] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ year: 2000, month0: 0 });
  const [focusDay, setFocusDay] = useState('');
  // the day the grid must take the focus on after the next render
  const wantDay = useRef('');
  // what this box last told its caller: any other value came from outside and replaces the text
  const told = useRef(value);

  const weekStart = opdWebConfig.calendarWeekStart;
  const locale = dateLocale();
  const picked = splitValue(value);
  const today = open ? hospitalNowLocal().slice(0, 10) : '';
  const wrong = parseTyped(text, withTime) === null;
  const shownError =
    error ||
    (showWrong && wrong ? (withTime ? copy.typedDateTimeWrong : copy.typedInvalid) : undefined);

  useEffect(() => {
    if (value === told.current) return;
    told.current = value;
    setText(formatTyped(value, withTime, names));
    setShowWrong(false);
  }, [value, withTime]);

  function tell(next: string, invalid: boolean) {
    told.current = next;
    onChange(next, invalid);
  }

  /** A value chosen in the popup: the box shows it at once. */
  function choose(next: string) {
    setText(formatTyped(next, withTime, names));
    setShowWrong(false);
    tell(next, false);
  }

  function onTyped(raw: string) {
    setText(raw);
    setShowWrong(false);
    const parsed = parseTyped(raw, withTime);
    tell(parsed ?? '', parsed === null);
  }

  /** Leaving the box: a whole date is tidied, anything else is named as wrong. */
  function settle() {
    const parsed = parseTyped(text, withTime);
    if (parsed === null) {
      setShowWrong(true);
    } else if (parsed) {
      setText(formatTyped(parsed, withTime, names));
    }
  }

  const close = useCallback((focusBack: boolean) => {
    setOpen(false);
    if (focusBack) triggerRef.current?.focus();
  }, []);

  function moveTo(day: string) {
    const date = parseIsoDay(day)!;
    setView({ year: date.getUTCFullYear(), month0: date.getUTCMonth() });
    setFocusDay(day);
  }

  /** The day chosen, or the one typed so far: "20-12-2026" still waiting for its time is the 20th. */
  function chosenDay(): string {
    return picked.day || parseTypedDay(text.trim().split(/\s+/)[0] ?? '') || '';
  }

  function openPopup() {
    // held inside the limits, so the grid always opens on a day that can take the focus
    const day = clampDay(chosenDay() || hospitalNowLocal().slice(0, 10), min, max);
    moveTo(day);
    wantDay.current = day;
    setOpen(true);
  }

  function showMonth(delta: number) {
    const to = shiftMonth(view.year, view.month0, delta);
    setView(to);
    setFocusDay(clampDay(addMonths(focusDay, delta), min, max));
  }

  function onDayKeyDown(event: KeyboardEvent<HTMLButtonElement>, iso: string) {
    const column = (parseIsoDay(iso)!.getUTCDay() - weekStart + 7) % 7;
    const to: Record<string, () => string> = {
      ArrowLeft: () => addDays(iso, -1),
      ArrowRight: () => addDays(iso, 1),
      ArrowUp: () => addDays(iso, -7),
      ArrowDown: () => addDays(iso, 7),
      Home: () => addDays(iso, -column),
      End: () => addDays(iso, 6 - column),
      PageUp: () => addMonths(iso, -1),
      PageDown: () => addMonths(iso, 1),
    };
    const step = to[event.key];
    if (!step) return;
    event.preventDefault();
    const next = clampDay(step(), min, max);
    moveTo(next);
    wantDay.current = next;
  }

  function pickDay(day: string) {
    // a day of the month before or after turns the page, so one day stays in the Tab order
    moveTo(day);
    if (!withTime) {
      choose(day);
      close(true);
      return;
    }
    const now = splitValue(hospitalNowLocal()).clock!;
    choose(joinValue(day, picked.clock ?? now));
  }

  function pickTime(change: (clock: Clock) => Clock) {
    const now = splitValue(hospitalNowLocal()).clock!;
    const day = chosenDay() || clampDay(today, min, max);
    const clock = picked.clock ?? { hour: now.hour, minute: 0 };
    choose(joinValue(day, change(clock)));
    moveTo(day);
  }

  function pickToday() {
    pickDay(today);
  }

  // the popup is placed against the window, so no card or dialog edge can cut it off
  const place = useCallback(() => {
    const box = boxRef.current?.getBoundingClientRect();
    const pop = popRef.current;
    if (!box || !pop) return;
    const gap = 4;
    const left = Math.max(gap, Math.min(box.left, window.innerWidth - pop.offsetWidth - gap));
    const below = box.bottom + gap;
    const above = box.top - pop.offsetHeight - gap;
    const fits = below + pop.offsetHeight <= window.innerHeight - gap;
    const top = fits
      ? below
      : above >= gap
        ? above
        : Math.max(gap, window.innerHeight - pop.offsetHeight - gap);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    // each time list starts with its chosen value in view
    popRef.current?.querySelectorAll<HTMLElement>('.dtp-list').forEach((list) => {
      const chosen = list.querySelector<HTMLElement>('[aria-selected="true"]');
      if (chosen) {
        list.scrollTop = chosen.offsetTop - (list.clientHeight - chosen.offsetHeight) / 2;
      }
    });
  }, [open, place]);

  useEffect(() => {
    if (!wantDay.current) return;
    popRef.current?.querySelector<HTMLElement>(`[data-day="${wantDay.current}"]`)?.focus();
    wantDay.current = '';
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close(true);
    };
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, close, place]);

  /** Tabbing out of the box or the popup closes it. */
  function onBlur(event: FocusEvent<HTMLDivElement>) {
    const next = event.relatedTarget as Node | null;
    if (open && next && !rootRef.current?.contains(next)) close(false);
  }

  const todayAllowed = Boolean(today) && isWithin(today, min, max);
  const clock = picked.clock;

  return (
    <FieldShell label={label} htmlFor={fieldId} hint={hint} error={shownError}>
      <div ref={rootRef} onBlur={onBlur}>
        <div ref={boxRef} className="dtp-box">
          <input
            id={fieldId}
            // the full keyboard: a number pad has no "-" to type a date with
            type="text"
            autoComplete="off"
            disabled={disabled}
            placeholder={withTime ? copy.typedDateTimePlaceholder : copy.typedPlaceholder}
            value={text}
            aria-invalid={shownError ? true : undefined}
            aria-describedby={
              shownError ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined
            }
            onChange={(e) => onTyped(e.target.value)}
            onBlur={settle}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && e.altKey) {
                e.preventDefault();
                openPopup();
              }
            }}
            className={cn(
              fieldControlClass,
              'min-w-0 flex-1',
              shownError ? 'border-destructive' : 'border-[var(--input-border)]',
            )}
          />
          <button
            ref={triggerRef}
            type="button"
            disabled={disabled}
            aria-label={copy.openFor.replace('{label}', label)}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => (open ? close(false) : openPopup())}
            className={cn(
              fieldControlClass,
              'dtp-open w-auto shrink-0 border-[var(--input-border)]',
            )}
          >
            <CalendarDays aria-hidden="true" className="size-[var(--size-icon-menu)]" />
          </button>
        </div>
        {open ? (
          <div
            ref={popRef}
            role="dialog"
            aria-label={withTime ? copy.dateTimeTitle : copy.dialogTitle}
            className="calendar-popover calendar-popover-fixed dtp-popover"
          >
            <div className="dtp-body">
              <div className="dtp-month">
                <div className="flex items-center justify-between gap-[var(--space-2)]">
                  <Button
                    type="button"
                    variant="outline"
                    className="touch-target"
                    aria-label={copy.previousMonth}
                    onClick={() => showMonth(-1)}
                  >
                    <ChevronLeft aria-hidden="true" className="size-[var(--size-icon-menu)]" />
                  </Button>
                  <p role="status" className="type-label-strong">
                    {calendarTitle(view, locale)}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="touch-target"
                    aria-label={copy.nextMonth}
                    onClick={() => showMonth(1)}
                  >
                    <ChevronRight aria-hidden="true" className="size-[var(--size-icon-menu)]" />
                  </Button>
                </div>
                <CalendarGrid
                  cells={monthGrid(view.year, view.month0, weekStart)}
                  weekStart={weekStart}
                  today={today}
                  value={picked.day}
                  min={min}
                  max={max}
                  locale={locale}
                  onPick={pickDay}
                  focusDay={focusDay}
                  onDayKeyDown={onDayKeyDown}
                />
              </div>
              {withTime ? (
                <div className="dtp-time">
                  <TimeList
                    part="hour"
                    label={copy.hour}
                    options={HOURS}
                    selected={clock ? ((clock.hour + 11) % 12) + 1 : null}
                    text={two}
                    onPick={(h) =>
                      pickTime((c) => ({ ...c, hour: (h % 12) + (c.hour >= 12 ? 12 : 0) }))
                    }
                  />
                  <TimeList
                    part="minute"
                    label={copy.minute}
                    options={MINUTES}
                    selected={clock ? clock.minute : null}
                    text={two}
                    onPick={(minute) => pickTime((c) => ({ ...c, minute }))}
                  />
                  <TimeList
                    part="period"
                    label={copy.period}
                    options={PERIODS}
                    selected={clock ? (clock.hour < 12 ? 0 : 1) : null}
                    text={(p) => (p === 0 ? copy.am : copy.pm)}
                    onPick={(p) => pickTime((c) => ({ ...c, hour: (c.hour % 12) + p * 12 }))}
                  />
                </div>
              ) : null}
            </div>
            <div className="dtp-foot">
              <Button
                type="button"
                variant="outline"
                className="touch-target"
                disabled={!todayAllowed}
                onClick={pickToday}
              >
                {copy.today}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="touch-target"
                disabled={text === ''}
                onClick={() => {
                  choose('');
                  close(true);
                }}
              >
                {copy.clearValue}
              </Button>
              <Button type="button" className="touch-target dtp-done" onClick={() => close(true)}>
                {copy.done}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </FieldShell>
  );
}
