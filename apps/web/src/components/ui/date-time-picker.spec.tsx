import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { Modal } from '@/components/ui/modal';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.calendar;

const told: Array<[string, boolean]> = [];

function Harness({
  initial = '',
  withTime,
  min,
  max,
  error,
}: {
  initial?: string;
  withTime?: boolean;
  min?: string;
  max?: string;
  error?: string;
}) {
  const [value, setValue] = useState(initial);
  const [version, setVersion] = useState(0);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        told.push(['submitted', false]);
      }}
    >
      <DateTimePicker
        key={version}
        label="Admitted at"
        value={value}
        withTime={withTime}
        min={min}
        max={max}
        error={error}
        onChange={(v, invalid) => {
          told.push([v, invalid]);
          setValue(v);
        }}
      />
      <p data-testid="value">{value}</p>
      <button type="button" onClick={() => setValue('2026-12-01')}>
        set from outside
      </button>
      <button
        type="button"
        onClick={() => {
          setValue('');
          setVersion((n) => n + 1);
        }}
      >
        empty the form
      </button>
    </form>
  );
}

const box = () => screen.getByLabelText('Admitted at') as HTMLInputElement;
const held = () => screen.getByTestId('value').textContent;
const trigger = () => screen.getByRole('button', { name: 'Open calendar: Admitted at' });
const popup = () => screen.queryByRole('dialog', { name: /Choose a date/ });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const day = (name: RegExp) => within(popup()!).getByRole('button', { name });
const option = (list: string, name: string) =>
  within(within(popup()!).getByRole('listbox', { name: list })).getByRole('option', { name });
const press = (key: string, element: Element = document.activeElement!) =>
  fireEvent.keyDown(element, { key });

beforeEach(() => {
  told.length = 0;
  jest.useFakeTimers();
  // 24 December 2026, 14:05 on the hospital clock
  jest.setSystemTime(new Date('2026-12-24T08:35:00.000Z'));
});
afterEach(() => {
  jest.useRealTimers();
});

describe('DateTimePicker: typing', () => {
  it('gives the value of a whole typed date and time, and tidies it on leaving', () => {
    render(<Harness withTime />);
    type('24-12-2026 14:30');
    expect(held()).toBe('2026-12-24T14:30');
    fireEvent.blur(box());
    expect(box().value).toBe('24-12-2026 02:30 PM');
    expect(box().getAttribute('aria-invalid')).toBeNull();
  });

  it('tells a half typed box from an empty one, and says what is wrong on leaving', () => {
    render(<Harness withTime />);
    type('24-12-2026');
    expect(told.at(-1)).toEqual(['', true]);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.blur(box());
    expect(screen.getByRole('alert').textContent).toBe(copy.typedDateTimeWrong);
    expect(box().getAttribute('aria-invalid')).toBe('true');
    expect(box().value).toBe('24-12-2026');
    type('');
    expect(told.at(-1)).toEqual(['', false]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the message of the form in place of its own', () => {
    render(<Harness error="Choose a day" />);
    type('nonsense');
    fireEvent.blur(box());
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(['Choose a day']);
  });

  it('follows a value set from outside, and empties half typed text with its form', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'set from outside' }));
    expect(box().value).toBe('01-12-2026');
    type('31-12');
    fireEvent.click(screen.getByRole('button', { name: 'empty the form' }));
    expect(box().value).toBe('');
  });
});

describe('DateTimePicker: month grid', () => {
  it('picks a date and closes, with the focus back on the calendar button', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    expect(document.activeElement?.getAttribute('data-day')).toBe('2026-12-24');
    fireEvent.click(day(/15 December 2026/));
    expect(held()).toBe('2026-12-15');
    expect(box().value).toBe('15-12-2026');
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(told).not.toContainEqual(['submitted', false]);
  });

  it('moves with the arrow keys, Home, End and Page keys', () => {
    render(<Harness initial="2026-12-24" />);
    fireEvent.click(trigger());
    const at = () => document.activeElement?.getAttribute('data-day');
    press('ArrowLeft');
    expect(at()).toBe('2026-12-23');
    press('ArrowUp');
    expect(at()).toBe('2026-12-16');
    press('End');
    expect(at()).toBe('2026-12-20');
    press('Home');
    expect(at()).toBe('2026-12-14');
    press('PageDown');
    expect(at()).toBe('2027-01-14');
    // one day is in the Tab order, the rest are reached with the arrows
    expect(popup()!.querySelectorAll('[data-day]:not([tabindex="-1"])')).toHaveLength(1);
  });

  it('never goes past the first and last day allowed', () => {
    render(<Harness min="2026-12-20" max="2026-12-24" />);
    fireEvent.click(trigger());
    press('ArrowRight');
    expect(document.activeElement?.getAttribute('data-day')).toBe('2026-12-24');
    press('PageUp');
    expect(document.activeElement?.getAttribute('data-day')).toBe('2026-12-20');
    expect((day(/19 December 2026/) as HTMLButtonElement).disabled).toBe(true);
    expect((day(/25 December 2026/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('has Today and Clear', () => {
    render(<Harness initial="2026-11-02" />);
    fireEvent.click(trigger());
    fireEvent.click(within(popup()!).getByRole('button', { name: copy.today }));
    expect(held()).toBe('2026-12-24');
    fireEvent.click(trigger());
    fireEvent.click(within(popup()!).getByRole('button', { name: copy.clearValue }));
    expect(held()).toBe('');
    expect(box().value).toBe('');
    expect(popup()).toBeNull();
  });

  it('cannot use Today when today is not allowed', () => {
    render(<Harness min="2027-01-01" />);
    fireEvent.click(trigger());
    const today = within(popup()!).getByRole('button', { name: copy.today }) as HTMLButtonElement;
    expect(today.disabled).toBe(true);
  });
});

describe('DateTimePicker: time lists', () => {
  it('takes hour, minute and AM or PM, today when no day is chosen yet', () => {
    render(<Harness withTime />);
    fireEvent.click(trigger());
    // it is 2 in the afternoon, so a first hour is taken as PM, and the box says so
    fireEvent.click(option(copy.hour, '10'));
    expect(held()).toBe('2026-12-24T22:00');
    fireEvent.click(option(copy.minute, '45'));
    fireEvent.click(option(copy.period, copy.am));
    expect(held()).toBe('2026-12-24T10:45');
    expect(box().value).toBe('24-12-2026 10:45 AM');
    expect(popup()).not.toBeNull();
    fireEvent.click(within(popup()!).getByRole('button', { name: copy.done }));
    expect(popup()).toBeNull();
  });

  it('keeps the chosen time when the day changes, and takes now when there is none', () => {
    render(<Harness withTime initial="2026-12-20T09:15" />);
    fireEvent.click(trigger());
    fireEvent.click(day(/22 December 2026/));
    expect(held()).toBe('2026-12-22T09:15');
    fireEvent.click(within(popup()!).getByRole('button', { name: copy.clearValue }));
    fireEvent.click(trigger());
    fireEvent.click(within(popup()!).getByRole('button', { name: copy.today }));
    expect(held()).toBe('2026-12-24T14:05');
  });

  it('reads 12 AM as midnight and 12 PM as noon', () => {
    render(<Harness withTime initial="2026-12-24T00:00" />);
    fireEvent.click(trigger());
    expect(option(copy.hour, '12').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(option(copy.period, copy.pm));
    expect(held()).toBe('2026-12-24T12:00');
  });

  it('moves along a list with the arrow keys, with one stop per list', () => {
    render(<Harness withTime initial="2026-12-24T09:59" />);
    fireEvent.click(trigger());
    const minute = option(copy.minute, '59');
    minute.focus();
    press('ArrowDown', minute);
    expect(held()).toBe('2026-12-24T09:00');
    expect(document.activeElement).toBe(option(copy.minute, '00'));
    press('ArrowUp');
    expect(held()).toBe('2026-12-24T09:59');
    const lists = within(popup()!).getAllByRole('listbox');
    expect(lists.map((l) => l.querySelectorAll('[tabindex="0"]').length)).toEqual([1, 1, 1]);
  });
});

describe('DateTimePicker: a half typed date', () => {
  it('keeps the typed day when the time is then picked from the lists', () => {
    render(<Harness withTime />);
    type('20-12-2026');
    fireEvent.click(trigger());
    // the grid opens on the typed day, not on today
    expect(document.activeElement?.getAttribute('data-day')).toBe('2026-12-20');
    fireEvent.click(option(copy.hour, '10'));
    fireEvent.click(option(copy.minute, '30'));
    fireEvent.click(option(copy.period, copy.am));
    expect(held()).toBe('2026-12-20T10:30');
    expect(box().value).toBe('20-12-2026 10:30 AM');
  });

  it('opens on a day that can be chosen when the typed one cannot', () => {
    render(<Harness min="2026-12-20" max="2026-12-24" />);
    type('30-12-2026');
    fireEvent.click(trigger());
    expect(document.activeElement?.getAttribute('data-day')).toBe('2026-12-24');
  });

  it('keeps one day in the Tab order after a day of the next month is picked', () => {
    render(<Harness withTime initial="2026-12-24T09:00" />);
    fireEvent.click(trigger());
    fireEvent.click(day(/10 January 2027/));
    fireEvent.click(within(popup()!).getByRole('button', { name: copy.nextMonth }));
    expect(popup()!.querySelectorAll('[data-day]:not([tabindex="-1"])')).toHaveLength(1);
  });
});

describe('DateTimePicker: closing', () => {
  it('closes with Escape and a click outside, and by the calendar button again', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    press('Escape');
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    fireEvent.click(trigger());
    fireEvent.mouseDown(document.body);
    expect(popup()).toBeNull();
    fireEvent.click(trigger());
    fireEvent.click(trigger());
    expect(popup()).toBeNull();
  });

  it('takes a click on the dimmed page before the dialog, which stays open', () => {
    const close = jest.fn();
    render(
      <Modal title="Add a charge" onClose={close}>
        <Harness />
      </Modal>,
    );
    const dimmed = screen.getByRole('dialog', { name: 'Add a charge' }).parentElement!;
    fireEvent.click(trigger());
    fireEvent.mouseDown(dimmed);
    expect(popup()).toBeNull();
    expect(close).not.toHaveBeenCalled();
    fireEvent.mouseDown(dimmed);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('takes Escape before the dialog it sits in, and the dialog takes the next one', () => {
    const close = jest.fn();
    render(
      <Modal title="Correct the time" onClose={close}>
        <Harness withTime />
      </Modal>,
    );
    fireEvent.click(trigger());
    press('Escape');
    expect(popup()).toBeNull();
    expect(close).not.toHaveBeenCalled();
    press('Escape');
    expect(close).toHaveBeenCalledTimes(1);
  });
});
