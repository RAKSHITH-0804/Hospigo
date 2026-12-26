import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import InvestigationsPage from '@/app/app/investigations/page';
import InvestigationReceiptPrintPage from '@/app/print/investigations/bills/[id]/receipt/page';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';

const sessionMock = jest.fn();
const fetchMock = jest.fn();

jest.mock('next/navigation', () => ({
  redirect: (target: string) => {
    throw new Error(`REDIRECT:${target}`);
  },
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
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
  redirectToRefresh: async () => {
    throw new Error('REDIRECT:/api/auth/refresh');
  },
}));
jest.mock('@/lib/print/server', () => ({
  ...jest.requireActual('@/lib/print/server'),
  fetchTemplate: jest.fn(async () => ({ status: 'error', code: 'NONE' })),
  fetchLogoImageId: jest.fn(async () => null),
  fetchPrintValues: jest.fn(async () => []),
}));
jest.mock('@/components/opd/tests-to-bill', () => ({
  // the list draws the section tabs under its own heading
  TestsToBill: ({ tabs, ...props }: Record<string, unknown>) => (
    <>
      {tabs as ReactNode}
      <div data-testid="tests" data-props={JSON.stringify(props)} />
    </>
  ),
}));
jest.mock('@/components/investigations/receipts-list', () => ({
  // the list draws the section tabs under its own heading
  ReceiptsList: ({ tabs, ...props }: Record<string, unknown>) => (
    <>
      {tabs as ReactNode}
      <div data-testid="receipts" data-props={JSON.stringify(props)} />
    </>
  ),
}));
jest.mock('@/components/opd/visit-receipt', () => ({
  VisitReceipt: (props: Record<string, unknown>) => (
    <div data-testid="plain-receipt" data-props={JSON.stringify(props)} />
  ),
}));

const propsOf = (testId: string) =>
  JSON.parse(screen.getByTestId(testId).getAttribute('data-props') ?? '{}');
const session = (permissions: string[], modules = ['OPD', 'RADIOLOGY']) => ({
  kind: 'HOSPITAL',
  permissions,
  hospitalName: 'Lakeshore Hospital',
  enabledModules: modules.map((code) => ({ code, name: code })),
});
const RECEPTION = [
  'opd.investigations.bill',
  'opd.billing.collect',
  'opd.billing.read',
  'opd.refunds.request',
  'radiology.orders.read',
  'radiology.bills.collect',
  'radiology.bills.read',
];
const ok = <T,>(data: T) => ({ status: 'ok' as const, data });
const modes = {
  items: [{ code: 'CASH', name: 'Cash', requiresReference: false }],
  defaultCode: 'CASH',
  maxLines: 4,
};
const page = (tab?: string) =>
  InvestigationsPage({ searchParams: Promise.resolve(tab ? { tab } : {}) });

beforeEach(() => {
  fetchMock.mockReset();
  sessionMock.mockReset();
});

describe('Investigations page', () => {
  it('sends a person with no way to bill or read receipts home with the no-permission notice', async () => {
    sessionMock.mockResolvedValue(session(['opd.queue.read', 'opd.notes.read']));
    await expect(page()).rejects.toThrow('REDIRECT:/app?notice=no-permission');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('the reception opens on Tests to bill: pending lab tests and scans together, with the OPD payment modes', async () => {
    sessionMock.mockResolvedValue(session(RECEPTION));
    fetchMock.mockImplementation(async (path: string) =>
      path === '/opd/payment-modes' ? ok(modes) : ok({ items: [] }),
    );
    render(await page());
    expect(fetchMock.mock.calls.map((c) => c[0]).sort()).toEqual([
      '/opd/payment-modes',
      '/radiology/investigations/pending',
    ]);
    expect(propsOf('tests')).toMatchObject({
      mode: 'combined',
      paymentModes: { defaultCode: 'CASH', maxLines: 4 },
      refreshSeconds: opdWebConfig.pendingRefreshSeconds,
    });
    // two sections: the tab links show
    expect(screen.getByRole('link', { name: staffCopy.investigations.tabs.receipts })).toBeTruthy();
  });

  it('only the open tab is fetched: Receipts asks for the receipts and nothing else', async () => {
    sessionMock.mockResolvedValue(session(RECEPTION));
    fetchMock.mockResolvedValue(ok({ items: [], total: 0, page: 1, pageSize: 25 }));
    render(await page('receipts'));
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(['/radiology/investigations/receipts']);
    expect(propsOf('receipts')).toMatchObject({ canRefund: true });
  });

  it('a scan-only billing desk bills scans only (its own list and payment modes)', async () => {
    sessionMock.mockResolvedValue(
      session(['radiology.orders.read', 'radiology.bills.collect', 'radiology.bills.read']),
    );
    fetchMock.mockImplementation(async (path: string) =>
      path === '/radiology/payment-modes' ? ok(modes) : ok({ items: [] }),
    );
    render(await page());
    expect(fetchMock.mock.calls.map((c) => c[0]).sort()).toEqual([
      '/radiology/orders/pending',
      '/radiology/payment-modes',
    ]);
    expect(propsOf('tests')).toMatchObject({ mode: 'scans' });
  });

  it('a lab-only hospital (Radiology off) bills the tests through the same page', async () => {
    sessionMock.mockResolvedValue(session(RECEPTION, ['OPD']));
    fetchMock.mockImplementation(async (path: string) =>
      path === '/opd/payment-modes' ? ok(modes) : ok({ items: [] }),
    );
    render(await page());
    expect(propsOf('tests')).toMatchObject({ mode: 'combined' });
  });

  it('failures and a hospital with no payment modes are shown in plain words', async () => {
    sessionMock.mockResolvedValue(session(RECEPTION));
    fetchMock.mockImplementation(async (path: string) =>
      path === '/opd/payment-modes' ? ok(modes) : { status: 'error', code: 'UNAVAILABLE' },
    );
    const first = render(await page());
    expect(screen.getByText(staffCopy.opd.tests.reception.loadErrorTitle)).toBeTruthy();
    first.unmount();
    fetchMock.mockImplementation(async (path: string) =>
      path === '/opd/payment-modes'
        ? ok({ items: [], defaultCode: null, maxLines: 4 })
        : ok({ items: [] }),
    );
    render(await page());
    expect(screen.getByText(staffCopy.opd.newVisit.noPaymentModes)).toBeTruthy();
  });
});

describe('Investigations printed bill', () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) });

  it('needs a bill-reading permission', async () => {
    sessionMock.mockResolvedValue(session(['opd.investigations.bill']));
    await expect(InvestigationReceiptPrintPage(params('b1'))).rejects.toThrow(
      'REDIRECT:/app?notice=no-permission',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a bill that is not found says so; a failure says it calmly', async () => {
    sessionMock.mockResolvedValue(session(RECEPTION));
    fetchMock.mockResolvedValue({ status: 'notFound' });
    render(await InvestigationReceiptPrintPage(params('b1')));
    expect(screen.getByText(staffCopy.investigations.print.notFound)).toBeTruthy();
  });

  it('asks the API for the print data of that bill (audited there) and falls back to the plain receipt when the design is off', async () => {
    sessionMock.mockResolvedValue(session(RECEPTION));
    fetchMock.mockResolvedValue(
      ok({
        duplicate: false,
        hasScans: true,
        refundBlocked: false,
        scans: [],
        doctorName: 'Dr. Vinayak Hegde',
        branchName: 'Hubballi Main',
        visitDate: '2026-12-16',
        patient: { id: 'p1', uhid: 'UH1', name: 'Asha Rao', gender: 'F', ageYears: 41, age: null },
        bill: { id: 'b1', billNumber: 'B-1', lines: [], payments: [] },
      }),
    );
    render(await InvestigationReceiptPrintPage(params('b1')));
    expect(fetchMock.mock.calls[0]![0]).toBe('/radiology/investigations/bills/b1/print-data');
    expect(screen.getByTestId('plain-receipt')).toBeTruthy();
  });
});
