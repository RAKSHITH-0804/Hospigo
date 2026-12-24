import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { SearchSelect, type SearchOption } from '@/components/ui/search-select';
import { staffCopy } from '@/config/staff-copy';

const options: SearchOption[] = [
  { value: 'v', label: 'Consultant visit', group: 'Visits' },
  { value: 's1', label: 'X-ray chest · ₹400', search: 'X-ray chest', group: 'Scans' },
  { value: 's2', label: 'USG abdomen · ₹900', search: 'USG abdomen', group: 'Scans' },
  { value: 'l1', label: 'Blood sugar · ₹80', search: 'Blood sugar', group: 'Lab tests' },
];

const told: string[] = [];
const sent = jest.fn();

function Harness({
  initial = 'v',
  onSearch,
}: {
  initial?: string;
  onSearch?: (t: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        sent();
      }}
    >
      <SearchSelect
        label="What was done"
        value={value}
        options={options}
        placeholder="Type to search"
        onSearch={onSearch}
        onChange={(v) => {
          told.push(v);
          setValue(v);
        }}
      />
      <p data-testid="value">{value}</p>
      <button type="button">elsewhere</button>
    </form>
  );
}

const box = () => screen.getByRole('combobox', { name: 'What was done' }) as HTMLInputElement;
const held = () => screen.getByTestId('value').textContent;
const rows = () => screen.queryAllByRole('option').map((o) => o.textContent);
const press = (key: string) => fireEvent.keyDown(box(), { key });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const open = () => {
  fireEvent.focus(box());
  fireEvent.click(box());
};
const leave = () =>
  fireEvent.blur(box(), { relatedTarget: screen.getByRole('button', { name: 'elsewhere' }) });
const lit = () =>
  document.getElementById(box().getAttribute('aria-activedescendant')!)?.textContent;

beforeEach(() => {
  told.length = 0;
  sent.mockClear();
});

describe('SearchSelect', () => {
  it('shows the picked row when closed, and every row under its heading when opened', () => {
    render(<Harness />);
    expect(box().value).toBe('Consultant visit');
    expect(rows()).toHaveLength(0);
    open();
    expect(box().getAttribute('aria-expanded')).toBe('true');
    expect(rows()).toHaveLength(4);
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-labelledby'))).toHaveLength(
      3,
    );
    expect(screen.getByRole('group', { name: 'Scans' }).textContent).toContain('X-ray chest');
    expect(screen.getByRole('option', { name: 'Consultant visit' }).ariaSelected).toBe('true');
  });

  it('narrows as typed, on any words of the name and never on the price', () => {
    const search = jest.fn();
    render(<Harness onSearch={search} />);
    open();
    type('chest ray');
    expect(rows()).toEqual(['X-ray chest · ₹400']);
    type('400');
    expect(rows()).toEqual([]);
    expect(screen.getByText(staffCopy.searchSelect.noMatch)).toBeTruthy();
    expect(search).toHaveBeenLastCalledWith('400');
  });

  it('moves with the arrow keys, wrapping, and Enter picks without sending the form', () => {
    render(<Harness />);
    open();
    expect(lit()).toBe('Consultant visit');
    press('ArrowUp');
    expect(lit()).toBe('Blood sugar · ₹80');
    press('ArrowDown');
    press('ArrowDown');
    expect(lit()).toBe('X-ray chest · ₹400');
    expect(fireEvent.keyDown(box(), { key: 'Enter' })).toBe(false);
    expect(held()).toBe('s1');
    expect(box().value).toBe('X-ray chest · ₹400');
    expect(rows()).toHaveLength(0);
    // with the list closed, Enter is the form's again
    expect(fireEvent.keyDown(box(), { key: 'Enter' })).toBe(true);
  });

  it('holds no value while other words are typed, so nothing unpicked can be saved', () => {
    render(<Harness />);
    open();
    type('ab');
    expect(held()).toBe('');
    leave();
    expect(held()).toBe('');
    expect(box().value).toBe('');
    expect(box().placeholder).toBe('Type to search');
    expect(rows()).toHaveLength(0);
  });

  it('takes the full name typed out as a pick, but never a half-typed one on Tab or leaving', () => {
    render(<Harness />);
    open();
    type('usg ABDOMEN');
    leave();
    expect(held()).toBe('s2');
    open();
    type('sug');
    press('Tab');
    leave();
    expect(held()).toBe('');
    expect(box().value).toBe('');
  });

  it('does not open just by taking the focus, so a message under it stays in view', () => {
    render(<Harness />);
    fireEvent.focus(box());
    expect(rows()).toHaveLength(0);
    press('ArrowDown');
    expect(rows()).toHaveLength(4);
  });

  it('selects the picked words, so typing again replaces them', () => {
    render(<Harness />);
    box().focus();
    fireEvent.click(box());
    type('chest');
    press('Enter');
    expect(box().value).toBe('X-ray chest · ₹400');
    expect([box().selectionStart, box().selectionEnd]).toEqual([0, box().value.length]);
  });

  it('keeps the same row lit when rows arrive above it', () => {
    const { rerender } = render(
      <SearchSelect
        label="Pick"
        value=""
        options={options.slice(2)}
        onChange={(v) => told.push(v)}
      />,
    );
    const input = screen.getByRole('combobox', { name: 'Pick' });
    fireEvent.click(input);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    rerender(
      <SearchSelect label="Pick" value="" options={options} onChange={(v) => told.push(v)} />,
    );
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(told).toEqual(['l1']);
  });

  it('Escape closes and keeps the pick; a tap picks', () => {
    render(<Harness />);
    open();
    press('ArrowDown');
    press('Escape');
    expect(rows()).toHaveLength(0);
    expect(held()).toBe('v');
    expect(told).toEqual([]);
    fireEvent.click(box());
    fireEvent.click(screen.getByRole('option', { name: /USG abdomen/ }));
    expect(held()).toBe('s2');
  });
});
