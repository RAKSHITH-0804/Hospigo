import { isValidElement, type ReactNode } from 'react';
import IpdLayout from './ipd/layout';

jest.mock('@/components/ipd/ipd-tabs', () => ({ IpdTabs: () => null }));

let permissions: string[] = [];
let modules = [{ code: 'IPD', name: 'Inpatient' }];
const redirectMock = jest.fn((to: string) => {
  throw new Error(`REDIRECT:${to}`);
});

jest.mock('next/navigation', () => ({ redirect: (to: string) => redirectMock(to) }));
jest.mock('@/lib/auth/module-guard', () => ({
  requireModule: jest.fn(async (code: string) => {
    if (!modules.some((m) => m.code === code)) {
      redirectMock('/app?notice=module-unavailable');
    }
    return { kind: 'HOSPITAL', permissions, enabledModules: modules };
  }),
}));

/** The layout answers the section tabs followed by the page itself. */
const through = async (children: ReactNode) => {
  const out = await IpdLayout({ children });
  return isValidElement<{ children: ReactNode[] }>(out) ? out.props.children[1] : String(out);
};

beforeEach(() => {
  redirectMock.mockClear();
  permissions = ['ipd.board.read'];
  modules = [{ code: 'IPD', name: 'Inpatient' }];
});

/** The hrefs the layout hands the section tabs. */
const tabHrefs = async () => {
  const out = await IpdLayout({ children: 'inside' });
  if (!isValidElement<{ children: ReactNode[] }>(out)) return [];
  const tabs = out.props.children[0];
  return isValidElement<{ items: { href: string }[] }>(tabs)
    ? tabs.props.items.map((item) => item.href)
    : [];
};

describe('Inpatient section gate', () => {
  it('lets a person with any ipd.* permission through', async () => {
    expect(await through('inside')).toBe('inside');
  });

  it('sends a person with no ipd.* permission to the dashboard', async () => {
    permissions = ['opd.visits.read', 'patients.registry.read'];
    await expect(through('inside')).rejects.toThrow('REDIRECT:/app?notice=no-permission');
  });

  it('shows the Approvals tab to who may decide either kind, and not to who only admits', async () => {
    for (const right of ['ipd.setup.write', 'ipd.refunds.approve']) {
      permissions = [right];
      expect(await tabHrefs()).toContain('/app/ipd/refunds');
    }
    permissions = ['ipd.admissions.create'];
    expect(await tabHrefs()).toEqual(['/app/ipd/admissions/new']);
  });

  it('sends everyone away when the module is off, whatever they hold', async () => {
    modules = [];
    permissions = ['ipd.setup.write'];
    await expect(through('inside')).rejects.toThrow('REDIRECT:/app?notice=module-unavailable');
  });
});
