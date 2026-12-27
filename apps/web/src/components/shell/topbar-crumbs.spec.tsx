import { render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/app-shell';
import type { ShellNavItem, ShellSubGroup } from '@/config/modules';
import { staffCopy } from '@/config/staff-copy';

let mockPath = '/app';
let mockQuery = '';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useSearchParams: () => new URLSearchParams(mockQuery),
  useRouter: () => ({ replace: jest.fn(), refresh: jest.fn() }),
}));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const ITEMS: ShellNavItem[] = [
  { href: '/app', label: 'Dashboard', icon: 'dashboard' },
  {
    href: '/app/ipd',
    label: 'IPD wards',
    icon: 'ipd',
    children: [
      { href: '/app/ipd', label: 'Ward dashboard' },
      { href: '/app/ipd/admissions', label: 'Admissions' },
    ],
  },
  { href: '/app/pharmacy', label: 'Pharmacy', icon: 'pharmacy' },
];

const PHARMACY: ShellSubGroup[] = [
  {
    label: '',
    items: [
      { key: 'dashboard', href: '/app/pharmacy', label: 'Pharmacy dashboard' },
      { key: 'stock', href: '/app/pharmacy?tab=stock', label: 'Stock', tab: 'stock' },
    ],
  },
];

const shell = (page: ReactNode = <div />) => (
  <AppShell
    title="Lakeshore Hospital"
    items={ITEMS}
    pharmacyGroups={PHARMACY}
    profileHref="/app/profile"
  >
    {page}
  </AppShell>
);

/** The words of the top bar's breadcrumb, read at once: nothing is waited for. */
const parts = () =>
  within(screen.getByRole('navigation', { name: staffCopy.kit.breadcrumbLabel }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('the last part of the breadcrumb comes from the menus, so it is there at once', () => {
  beforeEach(() => {
    mockQuery = '';
  });

  it.each([
    ['/app/ipd/admissions', ['Lakeshore Hospital', 'IPD wards', 'Admissions']],
    ['/app/ipd/admissions/a1', ['Lakeshore Hospital', 'IPD wards', 'Admissions']],
    ['/app/pharmacy', ['Lakeshore Hospital', 'Pharmacy', 'Pharmacy dashboard']],
    ['/app/profile', ['Lakeshore Hospital', staffCopy.account.title]],
  ])('%s', (path, expected) => {
    mockPath = path;
    render(shell());
    expect(parts()).toEqual(expected);
  });

  it('a Pharmacy tab is named by its address', () => {
    mockPath = '/app/pharmacy';
    mockQuery = 'tab=stock';
    render(shell());
    expect(parts()).toEqual(['Lakeshore Hospital', 'Pharmacy', 'Stock']);
  });

  it('a page in no menu takes its own title, even one that arrives after the shell', async () => {
    mockPath = '/app/somewhere';
    const view = render(shell());
    expect(parts()).toEqual(['Lakeshore Hospital']);
    // a loading skeleton first, then the page: the address does not change
    view.rerender(shell(<h1>Late page</h1>));
    await waitFor(() => expect(parts()).toEqual(['Lakeshore Hospital', 'Late page']));
  });
});
