import { render, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/app-shell';
import { pharmacyNavFor } from '@/config/pharmacy-nav';
import { staffCopy } from '@/config/staff-copy';

let pathname = '/app';
let search = '';
jest.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(search),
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
jest.mock('@/lib/patients/client', () => ({
  ...jest.requireActual('@/lib/patients/client'),
  patientsApi: jest.fn(async () => ({ ok: true, data: { count: 4 } })),
}));

const MAIN = [
  { href: '/app', label: 'Dashboard', icon: 'dashboard' },
  { href: '/app/patients', label: 'Patients', icon: 'patients' },
  { href: '/app/opd', label: 'OPD queue', icon: 'opd' },
  { href: '/app/ipd', label: 'IPD wards', icon: 'ipd' },
  { href: '/app/pharmacy', label: 'Pharmacy', icon: 'pharmacy' },
  { href: '/app/lab', label: 'Lab and radiology', icon: 'lab' },
  { href: '/app/settings', label: 'Settings', icon: 'settings' },
];

const adminPerms = [
  'pharmacy.inbox.read',
  'pharmacy.sales.write',
  'pharmacy.sales.read',
  'pharmacy.returns.approve',
  'pharmacy.stock.read',
  'pharmacy.stock.receive',
  'pharmacy.stock.adjust',
  'pharmacy.stock.writeoff',
  'pharmacy.masters.read',
  'pharmacy.customers.read',
  'pharmacy.offers.manage',
  'pharmacy.credit.settle',
  'pharmacy.reports.read',
];

const groupsFor = (permissions: string[]) =>
  pharmacyNavFor(permissions).map((g) => ({
    label: g.group === 'main' ? '' : (staffCopy.pharmacy.nav.groups[g.group] ?? ''),
    items: g.items.map((i) => ({
      key: i.key,
      href: i.href,
      label: staffCopy.pharmacy.nav.items[i.key] ?? i.key,
      tab: i.tab,
      alsoPaths: i.alsoPaths,
      badge: i.badge,
    })),
  }));

function shell(options: {
  path: string;
  query?: string;
  pharmacyOnly?: boolean;
  items?: typeof MAIN;
}) {
  pathname = options.path;
  search = options.query ?? '';
  return render(
    <AppShell
      title="Nandavana"
      items={options.items ?? MAIN}
      pharmacyGroups={groupsFor(adminPerms)}
      pharmacyOnly={options.pharmacyOnly}
    >
      <p>page</p>
    </AppShell>,
  );
}

const sidebar = () => document.querySelector('.shell-sidebar')!;
const current = () => within(sidebar() as HTMLElement).queryAllByRole('link', { current: 'page' });

describe('Pharmacy mode of the sidebar', () => {
  it('outside the Pharmacy: the main menu, and Pharmacy is ONE plain link (no sub-list, no chevron)', () => {
    shell({ path: '/app' });
    const nav = within(sidebar() as HTMLElement);
    for (const name of [
      'Dashboard',
      'Patients',
      'OPD queue',
      'IPD wards',
      'Pharmacy',
      'Lab and radiology',
      'Settings',
    ]) {
      expect(nav.getByRole('link', { name })).toBeTruthy();
    }
    expect(nav.getByRole('link', { name: 'Pharmacy' }).getAttribute('href')).toBe('/app/pharmacy');
    expect(nav.queryByText('Prescriptions')).toBeNull();
    expect(sidebar().querySelector('.shell-nav-chevron')).toBeNull();
    expect(nav.queryByTestId('hospital-menu-link')).toBeNull();
  });

  it('inside the Pharmacy: only the Pharmacy items under their labels, and a way back to the hospital menu', () => {
    shell({ path: '/app/pharmacy' });
    const nav = within(sidebar() as HTMLElement);
    for (const name of ['Patients', 'OPD queue', 'IPD wards', 'Lab and radiology', 'Settings']) {
      expect(nav.queryByRole('link', { name })).toBeNull();
    }
    for (const label of ['Sell', 'Stock', 'Lists', 'Money', 'Reports']) {
      expect(nav.getAllByText(label).length).toBeGreaterThan(0);
    }
    for (const name of [
      'Pharmacy dashboard',
      'Prescriptions',
      'New sale',
      'Bills',
      'Returns',
      'Opening stock',
      'Reports',
    ]) {
      expect(nav.getAllByRole('link', { name: new RegExp(`^${name}`) }).length).toBeGreaterThan(0);
    }
    const back = nav.getByTestId('hospital-menu-link');
    expect(back.getAttribute('href')).toBe('/app');
    expect(back.textContent).toContain('Hospital menu');
  });

  it('the counter is Pharmacy mode too; the Pharmacy settings are NOT', () => {
    shell({ path: '/app/pharmacy/counter' });
    expect(within(sidebar() as HTMLElement).getByTestId('hospital-menu-link')).toBeTruthy();
    document.body.innerHTML = '';
    shell({ path: '/app/settings/pharmacy-profile' });
    const nav = within(sidebar() as HTMLElement);
    expect(nav.queryByTestId('hospital-menu-link')).toBeNull();
    expect(nav.getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBe('page');
    expect(current()).toHaveLength(1);
  });

  it('a person who works in the Pharmacy only has no way back (nothing to go back to)', () => {
    shell({ path: '/app/pharmacy', pharmacyOnly: true });
    expect(within(sidebar() as HTMLElement).queryByTestId('hospital-menu-link')).toBeNull();
    expect(
      within(sidebar() as HTMLElement).getAllByRole('link', { name: /^Bills/ }).length,
    ).toBeGreaterThan(0);
  });

  it('exactly one item is current: New sale on the counter (Prescriptions is not), the tab item on a tab', () => {
    shell({ path: '/app/pharmacy/counter' });
    expect(current().map((a) => a.textContent)).toEqual(['New sale']);
    document.body.innerHTML = '';
    shell({ path: '/app/pharmacy', query: 'tab=stock' });
    expect(current().map((a) => a.textContent)).toEqual(['Stock']);
    document.body.innerHTML = '';
    shell({ path: '/app/pharmacy' });
    expect(current().map((a) => a.textContent)).toEqual(['Pharmacy dashboard']);
  });

  it('on Settings only Settings is current (OPD queue is not)', () => {
    shell({ path: '/app/settings/opd-rules' });
    expect(current().map((a) => a.getAttribute('aria-label'))).toEqual(['Settings']);
  });

  it('every item can be reached with the keyboard: they are plain links with no negative tab index', () => {
    shell({ path: '/app/pharmacy' });
    for (const a of within(sidebar() as HTMLElement).getAllByRole('link')) {
      expect(a.getAttribute('tabindex')).not.toBe('-1');
    }
  });
});
