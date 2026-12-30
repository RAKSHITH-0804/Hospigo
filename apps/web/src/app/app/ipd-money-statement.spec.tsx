import { render, screen, within } from '@testing-library/react';
import MoneyStatementPage from '@/app/print/ipd/admissions/[id]/money/page';
import { MoneyCharges } from '@/components/ipd/money-section';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import type { AccountView } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

const sessionMock = jest.fn();
const routes = new Map<string, unknown>();

jest.mock('next/navigation', () => ({
  redirect: (target: string) => {
    throw new Error(`REDIRECT:${target}`);
  },
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  usePathname: () => '/app/ipd',
}));
jest.mock('@/lib/patients/server', () => ({
  ...jest.requireActual('@/lib/patients/server'),
  fetchStaffOnServer: async (path: string) => routes.get(path) ?? { status: 'notFound' },
}));
jest.mock('@/lib/auth/guards', () => ({
  requirePermission: async (code: string) => {
    const session = await sessionMock();
    if (!session.permissions.includes(code)) {
      throw new Error('REDIRECT:/app?notice=no-permission');
    }
    return session;
  },
}));
jest.mock('@/lib/auth/module-guard', () => ({ requireModule: async () => undefined }));
jest.mock('@/lib/print/server', () => ({ fetchPrintValues: async () => [] }));
jest.mock('@/lib/terminology/server', () => ({ hospitalTerms: async () => ({}) }));
jest.mock('@/lib/terminology/terms-server', () => ({ enterTerms: () => undefined }));

const copy = staffCopy.ipd.statement;
const money = staffCopy.ipd.money;
const BOTH = ['ipd.charges.read', 'ipd.deposits.collect'];
const signedIn = (permissions: string[]) =>
  sessionMock.mockResolvedValue({
    id: 'u1',
    hospitalName: 'Nandavana Hospital',
    activeBranchName: 'Hubballi',
    permissions,
  });

const file = {
  id: 'adm-1',
  ipNumber: '2026/0001',
  admittedAt: '2026-11-22T06:00:00.000Z',
  patient: { name: 'Suresh Patil', uhid: '2627/00001' },
};

const deposit = (id: string, number: string, at: string, amountPaise: number) => ({
  id,
  receiptNumber: number,
  amountPaise,
  mode: 'UPI',
  referenceNo: `TXN ${id}`,
  at,
  by: 'Anitha Gowda',
});

const account = {
  open: true,
  admittedOn: '2026-11-22',
  today: '2026-11-25',
  postedPaise: 0,
  pendingPaise: 0,
  chargesPaise: 0,
  discountPaise: 0,
  balancePaise: 0,
  discountAboveCharges: false,
  billAlertPaise: 0,
  billAlert: false,
  // deliberately not the sum of the rows: the totals shown are the server's
  depositPaise: 1_500_000,
  refundedPaise: 200_000,
  depositHeldPaise: 1_300_000,
  toPayPaise: -1_300_000,
  refundablePaise: 1_300_000,
  deposits: [
    deposit('2', 'R26/00002', '2026-11-24T07:00:00.000Z', 500_000),
    deposit('1', 'R26/00001', '2026-11-22T07:00:00.000Z', 1_000_000),
  ],
  refunds: [
    {
      id: 'f1',
      amountPaise: 200_000,
      mode: 'Cash',
      at: '2026-11-23T07:00:00.000Z',
      by: 'Ravi Rao',
    },
  ],
  refundRequests: [
    {
      id: 'q1',
      amountPaise: 200_000,
      reason: 'Extra',
      status: 'APPROVED',
      at: '2026-11-23T06:00:00.000Z',
      by: 'Anitha Gowda',
      decidedAt: '2026-11-23T07:00:00.000Z',
      decidedBy: 'Ravi Rao',
      decisionNote: null,
      refundNumber: 'V26/00001',
      direct: false,
    },
  ],
  unsigned: [],
  pending: [],
  charges: [],
  discounts: [],
} as unknown as AccountView;

const load = (data: AccountView = account) => {
  routes.set('/ipd/admissions/adm-1', { status: 'ok', data: file });
  routes.set('/ipd/admissions/adm-1/account', { status: 'ok', data });
};
const page = () => MoneyStatementPage({ params: Promise.resolve({ id: 'adm-1' }) });

beforeEach(() => {
  routes.clear();
  sessionMock.mockReset();
});

describe('the deposit and refund statement', () => {
  it('lists every deposit and refund by date with the server totals', async () => {
    signedIn(BOTH);
    load();
    const { container } = render(await page());
    expect(container.querySelector('[data-print-ready="true"]')).not.toBeNull();
    const rows = within(screen.getByRole('table', { name: copy.title })).getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(rows[1]!.textContent).toContain('R26/00001');
    expect(rows[2]!.textContent).toContain(fill(money.refundIn, { mode: 'Cash' }));
    expect(rows[3]!.textContent).toContain('R26/00002');
    for (const text of [
      'Suresh Patil · IP number 2026/0001',
      '2627/00001',
      'TXN 1',
      'V26/00001',
      `${copy.totalReceived}${formatPaise(1_500_000)}`,
      `${copy.totalRefunded}${formatPaise(200_000)}`,
      `${copy.held}${formatPaise(1_300_000)}`,
    ]) {
      expect(container.textContent).toContain(text);
    }
  });

  it('says so when no money has moved', async () => {
    signedIn(BOTH);
    load({
      ...account,
      deposits: [],
      refunds: [],
      refundRequests: [],
      depositPaise: 0,
      refundedPaise: 0,
      depositHeldPaise: 0,
    });
    const { container } = render(await page());
    expect(screen.getByText(copy.none)).toBeTruthy();
    expect(screen.queryByRole('table', { name: copy.title })).toBeNull();
    expect(container.textContent).toContain(`${copy.held}${formatPaise(0)}`);
  });

  it.each(BOTH)('is refused to who holds only %s', async (only) => {
    signedIn([only]);
    load();
    await expect(page()).rejects.toThrow('no-permission');
  });

  it('prints nothing for an admission that was not found', async () => {
    signedIn(BOTH);
    const { container } = render(await page());
    expect(screen.getByText(copy.notFound)).toBeTruthy();
    expect(container.querySelector('[data-print-ready]')).toBeNull();
  });

  it.each([true, false])('offers the button only with the deposit right (%s)', (canCollect) => {
    render(
      <MoneyCharges
        admissionId="adm-1"
        state={{ account, error: null, setError: jest.fn(), reload: jest.fn() }}
        canWrite={false}
        canApprove={false}
        canCollect={canCollect}
      />,
    );
    expect(screen.queryByRole('button', { name: copy.print }) !== null).toBe(canCollect);
  });
});
