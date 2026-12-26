import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import StaffLayout from './layout';

jest.mock('next/navigation', () => ({
  usePathname: () => '/app',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
}));
jest.mock('next/link', () => {
  return function Link({ href, children }: { href: string; children: ReactNode }) {
    return <a href={href}>{children}</a>;
  };
});
jest.mock('@/lib/terminology/server', () => ({
  hospitalTerms: async () => ({}),
  termOr: (_terms: unknown, _key: string, fallback: string) => fallback,
}));

const session = { permissions: [] as string[], modules: [] as string[] };
jest.mock('@/lib/auth/guards', () => ({
  requireKind: async () => ({
    id: 'u1',
    displayName: 'Asha Rao',
    email: 'asha.rao@lakeshore.example.org',
    kind: 'HOSPITAL',
    hospitalName: 'Lakeshore Hospital',
    activeBranchId: 'b1',
    activeBranchName: 'Main',
    roleCodes: [],
    enabledModules: session.modules.map((code) => ({ code, name: code })),
    permissions: session.permissions,
  }),
}));

const fetchMock = jest.fn();

async function search(permissions: string[], modules: string[], text: string) {
  session.permissions = permissions;
  session.modules = modules;
  render(await StaffLayout({ children: <div /> }));
  const box = screen.getByRole('combobox', { name: 'Search Hospigo' });
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: text } });
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  return screen.queryAllByRole('option').map((o) => o.textContent ?? '');
}

beforeEach(() => {
  jest.useFakeTimers();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ items: [] }) });
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => jest.useRealTimers());

/** Only the reads the search makes (the shell has its own, for example the bell). */
const searched = () =>
  fetchMock.mock.calls.map((c) => c[0] as string).filter((url) => url.includes('q=st'));

describe('the search box of the staff layout', () => {
  it('offers and asks nothing the person has no right to', async () => {
    const found = await search([], ['OPD', 'PHARMACY', 'BILLING'], 'st');
    expect(found.join()).not.toMatch(/Stock|Staff|Suppliers|Settings/);
    expect(searched()).toEqual([]);
  });

  it('offers and asks nothing of a module that is off', async () => {
    const found = await search(['pharmacy.stock.read', 'pharmacy.masters.read'], [], 'st');
    expect(found.join()).not.toMatch(/Stock/);
    expect(searched()).toEqual([]);
  });

  it('offers the pages of the menu and asks the lists the person may read', async () => {
    const found = await search(
      ['pharmacy.stock.read', 'pharmacy.masters.read'],
      ['PHARMACY'],
      'st',
    );
    expect(found.join()).toMatch(/Stock/);
    expect(searched()).toEqual(['/api/staff/pharmacy/medicines?q=st&pageSize=5']);
  });
});
