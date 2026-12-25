import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import BillingBillsPage from '@/app/app/billing/bills/page';
import BillingDuesPage from '@/app/app/billing/dues/page';
import BillingLayout from '@/app/app/billing/layout';
import BillingPage from '@/app/app/billing/page';
import BillingRefundsPage from '@/app/app/billing/refunds/page';
import OpdRefundRequestsPage from '@/app/app/opd/refund-requests/page';
import StaffLayout from '@/app/app/layout';
import { ConsultationBillList, DepositReceiptList } from '@/components/billing/bill-lists';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';

const sessionMock = jest.fn();
const fetchMock = jest.fn();
let pathname = '/app/billing/refunds';

jest.mock('next/navigation', () => ({
  redirect: (target: string) => {
    throw new Error(`REDIRECT:${target}`);
  },
  usePathname: () => pathname,
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('next/link', () => {
  return function Link({ href, children, ...props }: { href: string; children: ReactNode }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});
jest.mock('@/lib/patients/server', () => ({
  ...jest.requireActual('@/lib/patients/server'),
  fetchStaffOnServer: (...args: unknown[]) => fetchMock(...args),
}));
jest.mock('@/lib/auth/guards', () => ({
  requireKind: async () => sessionMock(),
}));
jest.mock('@/lib/terminology/server', () => ({
  hospitalTerms: async () => ({}),
  termOr: (_: unknown, __: string, fallback: string) => fallback,
}));
jest.mock('@/lib/terminology/terms-server', () => ({ enterTerms: () => {} }));

const copy = staffCopy.billingArea;
const ALL_ON = ['OPD', 'IPD', 'PHARMACY', 'RADIOLOGY', 'BILLING'];
const ok = (data: unknown) => ({ status: 'ok', data });
const empty = { items: [], total: 0, page: 1, pageSize: 20 };

function signIn(permissions: string[], modules: string[] = ALL_ON) {
  sessionMock.mockResolvedValue({
    id: 'u1',
    kind: 'HOSPITAL',
    displayName: 'Meera Nair',
    email: 'meera@example.test',
    activeBranchId: 'b1',
    activeBranchName: 'Main',
    roleCodes: [],
    permissions,
    enabledModules: modules.map((code) => ({ code, name: code })),
  });
}
const asked = () => fetchMock.mock.calls.map((c) => c[0] as string).sort();

beforeEach(() => {
  sessionMock.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (path: string) =>
    ok(
      path === '/ipd/refund-requests'
        ? {
            waiting: [],
            decided: [],
            counts: { waiting: 0, approvedThisMonth: 0, rejectedThisMonth: 0 },
          }
        : empty,
    ),
  );
  pathname = '/app/billing/refunds';
});

describe('the Billing layout and its front page', () => {
  it('sends a person with no tab home', async () => {
    signIn(['opd.visits.read']);
    await expect(BillingLayout({ children: null })).rejects.toThrow(
      'REDIRECT:/app?notice=no-permission',
    );
    await expect(BillingPage()).rejects.toThrow('REDIRECT:/app?notice=no-permission');
  });

  it('shows only the tabs the person may open, and opens the first', async () => {
    signIn(['opd.billing.read']);
    render(await BillingLayout({ children: <p>page</p> }));
    expect(screen.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      '/app/billing/refunds',
      '/app/billing/bills',
    ]);
    await expect(BillingPage()).rejects.toThrow('REDIRECT:/app/billing/refunds');
  });
});

describe('Refunds and approvals', () => {
  const page = () => BillingRefundsPage({ searchParams: Promise.resolve({}) });

  it('asks only for the sections the person may see', async () => {
    signIn(['ipd.refunds.approve']);
    render(await page());
    expect(asked()).toEqual(['/ipd/refund-requests']);
    expect(screen.getByRole('region', { name: copy.refunds.ipdTitle })).toBeTruthy();
    expect(screen.queryByRole('region', { name: copy.refunds.opdTitle })).toBeNull();
    expect(screen.queryByRole('region', { name: copy.refunds.pharmacyTitle })).toBeNull();
  });

  it('has a section for each kind, side by side rights', async () => {
    signIn(['opd.billing.read', 'ipd.refunds.approve', 'pharmacy.sales.read']);
    render(await page());
    expect(asked()).toEqual(['/ipd/refund-requests', '/opd/refund-requests', '/pharmacy/returns']);
    for (const name of [copy.refunds.opdTitle, copy.refunds.ipdTitle, copy.refunds.pharmacyTitle]) {
      expect(screen.getByRole('region', { name })).toBeTruthy();
    }
    // the filter links stay on this page
    expect(
      screen
        .getAllByRole('link')
        .map((l) => l.getAttribute('href')!)
        .filter((h) => h.includes('status='))
        .every((h) => h.startsWith('/app/billing/refunds?status=')),
    ).toBe(true);
  });

  it('is closed to a person with none, and reads nothing', async () => {
    signIn(['opd.reports.read']);
    await expect(page()).rejects.toThrow('REDIRECT:/app?notice=no-permission');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Bills', () => {
  const page = (list?: string) =>
    BillingBillsPage({ searchParams: Promise.resolve(list ? { list } : {}) });

  it('fetches only the open list and offers only the lists the person may see', async () => {
    signIn(['opd.billing.read']);
    render(await page());
    expect(asked()).toEqual(['/opd/consultation-bills']);
    expect(screen.getByRole('navigation', { name: copy.bills.listsLabel }).textContent).toBe(
      `${copy.bills.lists.consultation}${copy.bills.lists.tests}`,
    );
  });

  it('never opens a list the person may not see, whatever the address says', async () => {
    signIn(['ipd.admissions.read', 'ipd.charges.read']);
    for (const list of ['consultation', 'pharmacy', 'tests', 'nonsense']) {
      fetchMock.mockClear();
      const view = render(await page(list));
      expect(asked()).toEqual(['/ipd/deposit-receipts']);
      view.unmount();
    }
  });

  it('is closed with only one of the two deposit rights', async () => {
    signIn(['ipd.charges.read']);
    await expect(page('deposits')).rejects.toThrow('REDIRECT:/app?notice=no-permission');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Dues', () => {
  it('reads the pharmacy dues for who may, and nothing for others', async () => {
    signIn(['pharmacy.credit.settle']);
    render(await BillingDuesPage());
    expect(asked()).toEqual(['/pharmacy/dues']);
    fetchMock.mockClear();
    signIn(['pharmacy.credit.settle'], ['OPD', 'BILLING']);
    await expect(BillingDuesPage()).rejects.toThrow('REDIRECT:/app?notice=no-permission');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the sidebar', () => {
  async function menu(permissions: string[]): Promise<string[]> {
    signIn(permissions);
    pathname = '/app';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, json: async () => ({}) });
    const view = render(await StaffLayout({ children: <div /> }));
    const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href')!);
    view.unmount();
    return hrefs;
  }

  it('has Billing from the rights people hold', async () => {
    expect(await menu(['opd.billing.read'])).toContain('/app/billing');
    expect(await menu(['opd.queue.read'])).not.toContain('/app/billing');
  });

  it('has the OPD queue item only with the queue right (an Admin would land on "no access")', async () => {
    const admin = await menu(['opd.billing.read', 'opd.reports.read', 'opd.visits.read']);
    expect(admin).toContain('/app/billing');
    expect(admin).not.toContain('/app/opd');
    expect(await menu(['opd.queue.read'])).toContain('/app/opd');
  });
});

describe('a branch without the Billing module', () => {
  const OFF = ALL_ON.filter((code) => code !== 'BILLING');
  const none = () => Promise.resolve({});
  const everything = [
    'opd.billing.read',
    'opd.reports.read',
    'opd.refunds.approve',
    'ipd.refunds.approve',
    'ipd.admissions.read',
    'ipd.charges.read',
    'pharmacy.sales.read',
  ];

  it('opens no Billing screen and reads nothing', async () => {
    signIn(['pharmacy.sales.read', 'opd.reports.read'], OFF);
    const gone = 'REDIRECT:/app?notice=module-unavailable';
    await expect(BillingLayout({ children: null })).rejects.toThrow(gone);
    await expect(BillingPage()).rejects.toThrow(gone);
    await expect(BillingBillsPage({ searchParams: none() })).rejects.toThrow(gone);
    await expect(BillingDuesPage()).rejects.toThrow(gone);
    await expect(BillingRefundsPage({ searchParams: none() })).rejects.toThrow(gone);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends every Billing address of an OPD person to their refund requests, with the query', async () => {
    signIn(everything, OFF);
    await expect(BillingPage()).rejects.toThrow('REDIRECT:/app/opd/refund-requests');
    await expect(
      BillingRefundsPage({ searchParams: Promise.resolve({ status: 'ALL', branch: 'ALL' }) }),
    ).rejects.toThrow('REDIRECT:/app/opd/refund-requests?status=ALL&branch=ALL');
    await expect(BillingBillsPage({ searchParams: none() })).rejects.toThrow(
      'REDIRECT:/app?notice=module-unavailable',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the OPD refund requests there, to be decided, and only those', async () => {
    signIn(everything, OFF);
    render(await OpdRefundRequestsPage({ searchParams: none() }));
    expect(asked()).toEqual(['/opd/refund-requests']);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ status: 'REQUESTED' });
    expect(screen.getByRole('region', { name: copy.refunds.opdTitle })).toBeTruthy();
    expect(
      screen
        .getAllByRole('link')
        .map((l) => l.getAttribute('href')!)
        .filter((h) => h.includes('status='))
        .every((h) => h.startsWith('/app/opd/refund-requests?status=')),
    ).toBe(true);
  });

  it('has that address go to Billing when Billing is on, and closed without the right', async () => {
    signIn(everything);
    await expect(
      OpdRefundRequestsPage({ searchParams: Promise.resolve({ status: 'APPROVED' }) }),
    ).rejects.toThrow('REDIRECT:/app/billing/refunds?status=APPROVED');
    signIn(['opd.queue.read'], OFF);
    await expect(OpdRefundRequestsPage({ searchParams: none() })).rejects.toThrow(
      'REDIRECT:/app?notice=no-permission',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('has a Refunds menu item instead of Billing', async () => {
    signIn(everything, OFF);
    pathname = '/app';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, json: async () => ({}) });
    render(await StaffLayout({ children: <div /> }));
    const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href')!);
    expect(hrefs).toContain('/app/opd/refund-requests');
    expect(hrefs).not.toContain('/app/billing');
  });
});

describe('the two new lists', () => {
  const patient = { uhid: 'UH1', name: 'Ramesh Kumar' };
  const bill = {
    id: 'b1',
    visitId: 'v1',
    billNumber: 'B-1',
    receiptNumbers: ['R-1'],
    createdAt: '2026-12-25T05:00:00Z',
    totalPaise: 60_000,
    paidPaise: 60_000,
    refundedPaise: 10_000,
    patient,
    doctorName: 'Dr. Prakash Rao',
  };
  const receipt = {
    id: 'r1',
    receiptNumber: 'R-9',
    createdAt: '2026-12-25T05:00:00Z',
    admissionId: 'adm1',
    ipNumber: 'IP-1',
    patient,
    amountPaise: 500_000,
    refundedPaise: 0,
    modes: ['Cash'],
  };

  it('shows the amount, what was returned, and a print button only with the print right', () => {
    const data = { items: [bill], total: 1, page: 1, pageSize: 20 };
    const view = render(<ConsultationBillList initial={data} canPrint />);
    expect(screen.getAllByText(formatPaise(60_000)).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(copy.bills.refunded.replace('{amount}', formatPaise(10_000))).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: copy.bills.print }).length).toBeGreaterThan(0);
    view.unmount();
    render(<ConsultationBillList initial={data} canPrint={false} />);
    expect(screen.queryByRole('button', { name: copy.bills.print })).toBeNull();
  });

  it('asks the app route (never the API) for a search', async () => {
    const reply = { items: [], total: 0, page: 1, pageSize: 25 };
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => reply });
    render(
      <DepositReceiptList
        initial={{ items: [receipt], total: 1, page: 1, pageSize: 25 }}
        canPrint={false}
      />,
    );
    expect(global.fetch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(copy.bills.deposits.search), {
      target: { value: 'IP-9' },
    });
    await waitFor(() => expect(screen.getByText(copy.bills.deposits.empty)).toBeTruthy());
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe(
      '/api/staff/ipd/deposit-receipts?page=1&q=IP-9',
    );
  });
});
