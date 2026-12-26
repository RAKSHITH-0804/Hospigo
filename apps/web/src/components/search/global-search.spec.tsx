import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { GlobalSearch } from '@/components/search/global-search';
import { recordKindsFor } from '@/lib/search/record-search';
import { NO_SEARCH_SOURCES, type SearchPage, type SearchSources } from '@/config/search';
import { patientsWebConfig } from '@/config/patients';

const mockPush = jest.fn();
let mockPath = '/app';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useRouter: () => ({ push: mockPush }),
}));

const PAGES: SearchPage[] = [
  { label: 'Dashboard', href: '/app', group: 'pages' },
  { label: 'Beds', context: 'IPD wards', href: '/app/ipd/beds', group: 'pages' },
  {
    label: 'Branding',
    context: 'Settings · Hospital',
    href: '/app/settings/branding',
    group: 'settings',
  },
];

const EVERY: SearchSources = {
  patients: true,
  medicines: true,
  bills: 'sales',
  testReceipts: true,
};

const patient = (id: string, name: string) => ({
  id,
  name,
  uhid: `U${id}`,
  gender: 'FEMALE',
  ageYears: 30,
  phone: null,
});

const ANSWERS: Record<string, unknown> = {
  '/api/staff/patients': { items: [patient('p1', 'Asha Rao')] },
  '/api/staff/pharmacy/billing/sales': {
    items: [{ id: 's1', saleNumber: 'PH-1', createdAt: '2026-12-01T10:00:00Z' }],
  },
  '/api/staff/radiology/investigations/receipts': {
    items: [{ id: 'r1', billNumber: 'T-1', patient: { name: 'Asha Rao', uhid: 'Up1' } }],
  },
  '/api/staff/pharmacy/medicines': {
    items: [{ id: 'm1', code: 'ASP75', name: 'Aspirin', strength: '75 mg', form: 'Tablet' }],
  },
};

const fetchMock = jest.fn();
const reply = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
const answer = async (url: string) => reply(ANSWERS[url.split('?')[0]!]);
const urls = () => fetchMock.mock.calls.map((c) => c[0] as string);

beforeEach(() => {
  jest.useFakeTimers();
  mockPath = '/app';
  mockPush.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(answer);
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  jest.useRealTimers();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

const input = () => screen.getByRole('combobox') as HTMLInputElement;
const options = () => screen.queryAllByRole('option').map((o) => o.textContent ?? '');
const selected = () =>
  screen.queryAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true');

async function type(value: string) {
  fireEvent.focus(input());
  fireEvent.change(input(), { target: { value } });
  await act(async () => {
    jest.advanceTimersByTime(patientsWebConfig.searchDebounceMs);
  });
}

const key = (name: string) => fireEvent.keyDown(input(), { key: name });

describe('GlobalSearch permissions', () => {
  it('sends no request at all without record rights, and still finds pages', async () => {
    render(<GlobalSearch pages={PAGES} sources={NO_SEARCH_SOURCES} />);
    await type('bed');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(options()).toEqual(['BedsIPD wards']);
  });

  it.each([
    [{ patients: true }, '/api/staff/patients?'],
    [{ medicines: true }, '/api/staff/pharmacy/medicines?'],
    [{ bills: 'sales' as const }, '/api/staff/pharmacy/billing/sales?'],
    [{ bills: 'sales/mine' as const }, '/api/staff/pharmacy/billing/sales/mine?'],
    [{ testReceipts: true }, '/api/staff/radiology/investigations/receipts?'],
  ])('asks only the allowed list (%o)', async (allowed, path) => {
    fetchMock.mockImplementation(async () => reply({ items: [] }));
    render(<GlobalSearch pages={PAGES} sources={{ ...NO_SEARCH_SOURCES, ...allowed }} />);
    await type('asha');
    expect(urls()).toHaveLength(1);
    expect(urls()[0]!.startsWith(path)).toBe(true);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'GET', cache: 'no-store' });
  });

  it('never asks the audited lists', async () => {
    render(<GlobalSearch pages={PAGES} sources={EVERY} />);
    await type('asha');
    for (const url of urls()) expect(url).not.toMatch(/ipd|consultation-bills|deposit/);
  });
});

describe('GlobalSearch requests', () => {
  it('waits for the minimum length and says so', async () => {
    render(<GlobalSearch pages={PAGES} sources={EVERY} />);
    await type('a');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText('Type at least 2 characters to search records.')).toBeTruthy();
  });

  it('asks once after typing pauses, not on every key', async () => {
    render(<GlobalSearch pages={PAGES} sources={{ ...NO_SEARCH_SOURCES, patients: true }} />);
    fireEvent.focus(input());
    for (const value of ['as', 'ash', 'asha']) {
      fireEvent.change(input(), { target: { value } });
      await act(async () => {
        jest.advanceTimersByTime(patientsWebConfig.searchDebounceMs - 1);
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(urls()).toEqual(['/api/staff/patients?sort=newest&page=1&pageSize=5&q=asha']);
  });

  it('aborts the earlier request and never shows its late answer', async () => {
    const pending: Array<(v: unknown) => void> = [];
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((_url: string, init: { signal: AbortSignal }) => {
      signals.push(init.signal);
      return new Promise((resolve) => pending.push(resolve));
    });
    render(<GlobalSearch pages={PAGES} sources={{ ...NO_SEARCH_SOURCES, patients: true }} />);
    await type('asha');
    await type('ravi');
    expect(signals[0]!.aborted).toBe(true);
    expect(signals[1]!.aborted).toBe(false);
    await act(async () => {
      pending[0]!(reply({ items: [patient('old', 'Asha Old')] }));
    });
    expect(options()).toEqual([]);
    expect(screen.getByText('Searching…')).toBeTruthy();
    await act(async () => {
      pending[1]!(reply({ items: [patient('new', 'Ravi Kumar')] }));
    });
    expect(options()).toHaveLength(1);
    expect(options()[0]).toContain('Ravi Kumar');
  });

  it('writes nothing to browser storage', async () => {
    const set = jest.spyOn(Storage.prototype, 'setItem');
    render(<GlobalSearch pages={PAGES} sources={EVERY} />);
    await type('asha');
    key('Enter');
    expect(set).not.toHaveBeenCalled();
    set.mockRestore();
  });
});

describe('GlobalSearch results', () => {
  it('groups them, with combobox and listbox wiring', async () => {
    render(<GlobalSearch pages={PAGES} sources={EVERY} />);
    await type('as');
    const list = screen.getByRole('listbox');
    expect(input().getAttribute('aria-expanded')).toBe('true');
    expect(input().getAttribute('aria-controls')).toBe(list.id);
    for (const name of [
      'Patients',
      'Pharmacy bills',
      'Test and scan bills',
      'Medicines',
      'Pages',
    ]) {
      expect(within(list).getByRole('group', { name })).toBeTruthy();
    }
    expect(input().getAttribute('aria-activedescendant')).toBe(selected()!.id);
  });

  it('says when nothing is found', async () => {
    fetchMock.mockImplementation(async () => reply({ items: [] }));
    render(<GlobalSearch pages={PAGES} sources={EVERY} />);
    await type('zzz');
    expect(screen.getByText('No results for “zzz”.')).toBeTruthy();
  });

  it('shows a failed list without losing the others, and retries', async () => {
    let fail = true;
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith('/api/staff/patients') && fail
        ? reply({ code: 'UNAVAILABLE' }, 503)
        : answer(url),
    );
    render(<GlobalSearch pages={PAGES} sources={EVERY} />);
    await type('asha');
    expect(screen.getByRole('alert').textContent).toContain('Patients could not be searched.');
    expect(screen.getByRole('group', { name: 'Medicines' })).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await act(async () => {
      jest.advanceTimersByTime(patientsWebConfig.searchDebounceMs);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('group', { name: 'Patients' })).toBeTruthy();
  });

  it('treats a text the API refuses as nothing found', async () => {
    fetchMock.mockImplementation(async () =>
      reply({ code: 'VALIDATION', fieldErrors: { q: 'INVALID' } }, 400),
    );
    render(<GlobalSearch pages={PAGES} sources={{ ...NO_SEARCH_SOURCES, patients: true }} />);
    await type('%%');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('No results for “%%”.')).toBeTruthy();
  });
});

describe('GlobalSearch keyboard and links', () => {
  it('moves with the arrows, wraps and opens with Enter', async () => {
    render(<GlobalSearch pages={PAGES} />);
    await type('b');
    expect(options()).toHaveLength(3);
    const first = selected()!.textContent;
    key('ArrowDown');
    expect(selected()!.textContent).not.toBe(first);
    key('ArrowUp');
    key('ArrowUp');
    expect(selected()!.textContent).toContain('Branding');
    key('Enter');
    expect(mockPush).toHaveBeenCalledWith('/app/settings/branding');
    expect(input().value).toBe('');
    expect(input().getAttribute('aria-expanded')).toBe('false');
  });

  it.each([
    ['Patients', '/app/patients/p1'],
    ['Pharmacy bills', '/app/pharmacy?tab=bills&bill=s1'],
    ['Test and scan bills', '/app/investigations?tab=receipts&find=T-1'],
    ['Medicines', '/app/pharmacy?tab=medicines&find=ASP75'],
  ])('opens the chosen record (%s)', async (group, href) => {
    render(<GlobalSearch pages={PAGES} sources={EVERY} />);
    await type('as');
    fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('option'));
    expect(mockPush).toHaveBeenCalledWith(href);
  });

  it('keeps the highlighted page when records arrive above it', async () => {
    render(<GlobalSearch pages={PAGES} sources={{ ...NO_SEARCH_SOURCES, patients: true }} />);
    await type('beds');
    expect(options()).toHaveLength(2);
    expect(selected()!.textContent).toContain('IPD wards');
  });

  it('does nothing on Enter while the only results are still on the way', async () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    render(<GlobalSearch pages={PAGES} sources={{ ...NO_SEARCH_SOURCES, patients: true }} />);
    await type('asha');
    key('Enter');
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('GlobalSearch opening, closing and focus', () => {
  const shell = (props: { scopeKey?: string } = {}) => (
    <>
      <button type="button">Elsewhere</button>
      <textarea aria-label="Notes" />
      <GlobalSearch pages={PAGES} sources={EVERY} {...props} />
    </>
  );

  it('opens with Ctrl+K and Cmd+K from anywhere, and Escape returns the focus', async () => {
    render(shell());
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      const notes = screen.getByLabelText('Notes');
      act(() => notes.focus());
      await act(async () => {
        fireEvent.keyDown(notes, { key: 'k', ...modifier });
      });
      expect(document.activeElement).toBe(input());
      expect(input().getAttribute('aria-expanded')).toBe('true');
      await type('asha');
      await act(async () => {
        key('Escape');
      });
      expect(input().getAttribute('aria-expanded')).toBe('false');
      expect(input().value).toBe('');
      expect(screen.queryByRole('option')).toBeNull();
      expect(document.activeElement).toBe(notes);
    }
  });

  it('clears everything when the focus leaves, and aborts the request', async () => {
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation((_url: string, init: { signal: AbortSignal }) => {
      signal = init.signal;
      return new Promise(() => undefined);
    });
    render(shell());
    act(() => input().focus());
    await type('asha');
    await act(async () => {
      screen.getByRole('button', { name: 'Elsewhere' }).focus();
    });
    expect(input().value).toBe('');
    expect(input().getAttribute('aria-expanded')).toBe('false');
    expect(signal!.aborted).toBe(true);
  });

  it('drops the results when the branch changes and when the page changes', async () => {
    const view = render(shell({ scopeKey: 'b1' }));
    await type('asha');
    expect(options().length).toBeGreaterThan(0);
    view.rerender(shell({ scopeKey: 'b2' }));
    expect(input().value).toBe('');
    expect(screen.queryByRole('option')).toBeNull();
    await type('asha');
    mockPath = '/app/patients';
    view.rerender(shell({ scopeKey: 'b2' }));
    expect(input().value).toBe('');
  });

  it('gives the focus back to the page when the shortcut was used with nothing focused', async () => {
    render(shell());
    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    });
    expect(document.activeElement).toBe(input());
    await act(async () => {
      key('Escape');
    });
    expect(document.activeElement).toBe(document.body);
  });

  it('stays closed behind an open dialog', () => {
    render(
      <div inert>
        <GlobalSearch pages={PAGES} />
      </div>,
    );
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(input().getAttribute('aria-expanded')).toBe('false');
  });

  it('is a button that opens a dialog on a narrow screen and gives the focus back', async () => {
    window.matchMedia = jest.fn().mockReturnValue({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    });
    const view = render(
      <div>
        <p>Page behind</p>
        <GlobalSearch pages={PAGES} />
      </div>,
    );
    const trigger = screen.getByRole('button', { name: 'Open search' });
    act(() => trigger.focus());
    await act(async () => {
      fireEvent.click(trigger);
    });
    expect(screen.getByRole('dialog', { name: 'Search Hospigo' })).toBeTruthy();
    expect(document.activeElement).toBe(input());
    expect(view.getByText('Page behind').hasAttribute('inert')).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close search' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(view.getByText('Page behind').hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });
});

describe('phone numbers', () => {
  it('are not sent to the lists that cannot search by phone', () => {
    for (const phone of ['9876543210', '+91 98765 43210', '098765-43210']) {
      const kinds = recordKindsFor(EVERY, phone);
      expect(kinds).toContain('patients');
      expect(kinds).not.toContain('bills');
      expect(kinds).not.toContain('medicines');
      expect(kinds).not.toContain('testReceipts');
    }
    // a bill number or a short code is not a phone number
    for (const text of ['2026000123', 'PB-9876543210']) {
      expect(recordKindsFor(EVERY, text)).toEqual(expect.arrayContaining(['bills', 'medicines']));
    }
  });
});
