import { act, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/app-shell';
import { DataTable } from '@/components/ui/data-table';
import { TableFit } from '@/components/ui/table-fit';
import { ipdSections } from '@/config/modules/ipd';
import { pageIconFor } from '@/config/page-icons';
import { activeChildHref } from '@/lib/nav/active-item';

let mockPath = '/app';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useRouter: () => ({ replace: jest.fn(), refresh: jest.fn() }),
}));
jest.mock('next/link', () => {
  return function Link({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

const ITEMS = [
  { href: '/app', label: 'Dashboard', icon: 'dashboard' },
  {
    href: '/app/ipd',
    label: 'Inpatient',
    icon: 'ipd',
    children: [
      { href: '/app/ipd', label: 'Overview' },
      { href: '/app/ipd/beds', label: 'Beds' },
    ],
  },
];

function shell() {
  return render(
    <AppShell title="Lakeshore Hospital" items={ITEMS}>
      <div />
    </AppShell>,
  );
}

describe('the pages of a section in the sidebar', () => {
  it('are listed under the current section only, with one current page', () => {
    mockPath = '/app/ipd/beds';
    shell();
    const sidebar = screen.getByTestId('shell-sidebar');
    expect(
      within(sidebar).getByRole('link', { name: 'Inpatient' }).getAttribute('aria-current'),
    ).toBe('true');
    expect(within(sidebar).getByRole('link', { name: 'Beds' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(sidebar.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('are not listed while the person is elsewhere', () => {
    mockPath = '/app';
    shell();
    expect(screen.queryByRole('link', { name: 'Beds' })).toBeNull();
  });

  it('match a page under them; the section root matches only itself', () => {
    const parent = { href: '/app/ipd' };
    const children = [{ href: '/app/ipd' }, { href: '/app/ipd/admissions' }];
    expect(activeChildHref('/app/ipd', parent, children)).toBe('/app/ipd');
    expect(activeChildHref('/app/ipd/admissions/1', parent, children)).toBe('/app/ipd/admissions');
    expect(activeChildHref('/app/ipd/reports', parent, children)).toBeUndefined();
  });

  it('give a record page to the list that owns its records', () => {
    const parent = { href: '/app/patients' };
    const children = [{ href: '/app/patients', ownsRecords: true }, { href: '/app/patients/new' }];
    expect(activeChildHref('/app/patients/abc', parent, children)).toBe('/app/patients');
    expect(activeChildHref('/app/patients/new', parent, children)).toBe('/app/patients/new');
  });

  it('follow the permissions of the person, as the section tabs do', () => {
    expect(ipdSections(['ipd.tally.sign']).map((i) => i.href)).toEqual(['/app/ipd/tally']);
    expect(ipdSections([])).toEqual([]);
  });
});

describe('the icon beside a page title', () => {
  it('is chosen by the longest address', () => {
    expect(pageIconFor('/app')).toBe('dashboard');
    expect(pageIconFor('/app/patients/1')).toBe('patients');
    expect(pageIconFor('/admin/library')).toBe('library');
    expect(pageIconFor('/app/unknown')).toBeUndefined();
  });
});

describe('a table never scrolls sideways', () => {
  const columns = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `c${i}`, header: `C${i}`, cell: () => 'x' }));

  it('stacks by its number of columns when the page does not say', () => {
    for (const [count, tier] of [
      [3, 'tight'],
      [4, 'snug'],
      [5, 'medium'],
      [8, 'wide'],
    ] as const) {
      const { container, unmount } = render(
        <DataTable ariaLabel="Lines" rows={[{ id: '1' }]} columns={columns(count)} />,
      );
      expect(container.firstElementChild?.className).toContain(`table-stacks-${tier}`);
      expect(container.firstElementChild?.className).not.toContain('overflow-x');
      unmount();
    }
  });

  it('stacks when its content is wider than the box, and unstacks when the box is wide enough', () => {
    let measure: () => void = () => undefined;
    const original = global.ResizeObserver;
    global.ResizeObserver = class {
      constructor(callback: () => void) {
        measure = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    let boxWidth = 300;
    const { container } = render(
      <TableFit className="box">
        <table />
      </TableFit>,
    );
    const box = container.firstElementChild as HTMLDivElement;
    Object.defineProperty(box, 'clientWidth', { get: () => boxWidth });
    Object.defineProperty(box, 'scrollWidth', { get: () => 500 });
    act(() => measure());
    expect(box.className).toContain('is-stacked');
    boxWidth = 520;
    act(() => measure());
    expect(box.className).not.toContain('is-stacked');
    global.ResizeObserver = original;
  });
});
