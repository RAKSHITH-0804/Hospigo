import { render, screen } from '@testing-library/react';
import PharmacyLayout from './pharmacy/layout';
import PharmacyPage from './pharmacy/page';
import LandingPage from './landing/page';
import { staffCopy } from '@/config/staff-copy';

let permissions: string[] = [];
let modules = [{ code: 'PHARMACY', name: 'Pharmacy' }];
const redirectMock = jest.fn((to: string, _type?: string) => {
  throw new Error(`REDIRECT:${to}`);
});

jest.mock('next/navigation', () => ({
  redirect: (to: string, type?: string) => redirectMock(to, type),
  RedirectType: { push: 'push', replace: 'replace' },
}));

const session = () => ({
  kind: 'HOSPITAL',
  permissions,
  enabledModules: modules,
});

jest.mock('@/lib/auth/guards', () => ({ requireKind: jest.fn(async () => session()) }));
jest.mock('@/lib/auth/module-guard', () => ({
  requireModule: jest.fn(async (code: string) => {
    if (!modules.some((m) => m.code === code)) {
      redirectMock('/app?notice=module-unavailable');
    }
    return session();
  }),
}));

const fetchMock = jest.fn();
jest.mock('@/lib/patients/server', () => ({
  fetchStaffOnServer: (...a: unknown[]) => fetchMock(...a),
  serverErrorCode: () => 'UNAVAILABLE',
}));

beforeEach(() => {
  redirectMock.mockClear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ status: 'error' });
  permissions = ['pharmacy.stock.read'];
  modules = [{ code: 'PHARMACY', name: 'Pharmacy' }];
});

describe('Pharmacy home (P1-0)', () => {
  it('renders the empty home with the words from the copy file and no numbers', async () => {
    // a Pharmacy permission that opens no list lands on the dashboard; when its numbers cannot be loaded it says so calmly
    permissions = ['pharmacy.register.read'];
    render(await PharmacyPage());
    expect(screen.getByText(staffCopy.pharmacy.dashboard.loadError)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/pharmacy/dashboard');
  });

  it('the layout lets a person with a pharmacy permission through', async () => {
    const out = await PharmacyLayout({ children: 'inside' });
    expect(out).toBe('inside');
  });

  it('the layout sends a person with no pharmacy permission to the dashboard', async () => {
    permissions = ['opd.visits.read', 'patients.registry.read'];
    await expect(PharmacyLayout({ children: 'inside' })).rejects.toThrow(
      'REDIRECT:/app?notice=no-permission',
    );
  });

  it('the layout sends everyone away when the module is off, whatever they hold', async () => {
    modules = [];
    permissions = ['pharmacy.stock.read', 'pharmacy.settings.write'];
    await expect(PharmacyLayout({ children: 'inside' })).rejects.toThrow(
      'REDIRECT:/app?notice=module-unavailable',
    );
  });
});

describe('Landing page after sign-in', () => {
  it('sends a pharmacy-only person to the Pharmacy home', async () => {
    await expect(LandingPage()).rejects.toThrow('REDIRECT:/app/pharmacy');
  });

  it('replaces the history entry (never pushes), so Back does not loop', async () => {
    await expect(LandingPage()).rejects.toThrow('REDIRECT:/app/pharmacy');
    expect(redirectMock).toHaveBeenCalledWith('/app/pharmacy', 'replace');
    permissions = ['opd.visits.read'];
    await expect(LandingPage()).rejects.toThrow('REDIRECT:/app');
    expect(redirectMock).toHaveBeenLastCalledWith('/app', 'replace');
  });

  it('sends everybody else to the dashboard', async () => {
    permissions = ['opd.visits.read'];
    await expect(LandingPage()).rejects.toThrow('REDIRECT:/app');
  });
});
