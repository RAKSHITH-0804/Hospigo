import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { DashboardInsights } from '@/components/dashboard/dashboard-insights';
import { ApprovalsScreen } from '@/components/ipd/approvals-screen';
import { IpdDashboard } from '@/components/ipd/ipd-dashboard';
import { MoneyCharges, useAccount } from '@/components/ipd/money-section';
import { RefundLimitCard } from '@/components/ipd/refund-limit-card';
import { notificationIdsFor, NOTIFICATION_SOURCES } from '@/config/notifications';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { isAllowedIpdCall, IPD_SETUP_HREF } from '@/lib/ipd/routes';
import type { AccountView, IpdCounts, RefundList } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { banner, lineOf } from '@/test/form-errors';

/** A required field's label ends with the mark. */
const req = (label: string) => `${label} ${staffCopy.field.requiredMark}`;

const get = jest.fn();
const send = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  loadDepositOptions: () => Promise.resolve({ ok: false, status: 403, code: 'FORBIDDEN' }),
  ipdGet: (...a: unknown[]) => get(...a),
  ipdSend: (...a: unknown[]) => send(...a),
}));

const money = staffCopy.ipd.money;
const limitCopy = staffCopy.ipd.setup.refundLimit;

const account = (over: Partial<AccountView> = {}): AccountView => ({
  open: true,
  admittedOn: '2026-11-22',
  today: '2026-11-24',
  postedPaise: 0,
  pendingPaise: 0,
  chargesPaise: 0,
  discountPaise: 0,
  balancePaise: 0,
  discountAboveCharges: false,
  billAlertPaise: 0,
  billAlert: false,
  depositPaise: 100_000,
  refundedPaise: 0,
  depositHeldPaise: 100_000,
  toPayPaise: -100_000,
  deposits: [],
  refundablePaise: 100_000,
  refunds: [],
  refundRequests: [],
  unsigned: [],
  pending: [],
  charges: [],
  discounts: [],
  ...over,
});

function Charges({ value, canRefund = true }: { value: AccountView; canRefund?: boolean }) {
  const state = useAccount({
    admissionId: 'adm-1',
    initial: {
      ...value,
      // the deposit card is drawn when there is a deposit
      deposits: [
        {
          id: 'r1',
          receiptNumber: '2627/1',
          amountPaise: value.depositPaise,
          mode: 'Cash',
          referenceNo: null,
          at: '2026-11-23T05:00:00.000Z',
          by: 'Anitha Gowda',
        },
      ],
    },
    initialErrorCode: null,
    changed: null,
  });
  return (
    <MoneyCharges
      admissionId="adm-1"
      state={state}
      canWrite={false}
      canApprove={false}
      canRefund={canRefund}
    />
  );
}

const button = (name: string) => screen.queryByRole('button', { name });

beforeEach(() => {
  get.mockReset();
  send.mockReset().mockResolvedValue({ ok: true, data: { id: 'x' } });
});

describe('the refund buttons', () => {
  it('asks for approval as before for who may not refund alone', () => {
    render(<Charges value={account()} />);
    expect(button(money.requestRefund)).not.toBeNull();
    expect(button(money.refundNow)).toBeNull();
    expect(button(money.askForApproval)).toBeNull();
  });

  it('gives an Admin within the limit Refund now only', () => {
    const value = account({
      refundAlone: { limitPaise: null, maxPaise: 100_000, waitingPaise: 0 },
    });
    render(<Charges value={value} />);
    expect(button(money.refundNow)).not.toBeNull();
    expect(button(money.askForApproval)).toBeNull();
    expect(button(money.requestRefund)).toBeNull();
  });

  it('adds Ask for approval only above what may be refunded alone, and says why', () => {
    const value = account({
      refundAlone: { limitPaise: 30_000, maxPaise: 30_000, waitingPaise: 0 },
    });
    const { unmount } = render(<Charges value={value} />);
    expect(button(money.refundNow)).not.toBeNull();
    expect(button(money.askForApproval)).not.toBeNull();
    expect(screen.getByText(fill(money.aloneAbove, { amount: formatPaise(30_000) }))).toBeTruthy();
    unmount();
    // never alone
    render(
      <Charges value={account({ refundAlone: { limitPaise: 0, maxPaise: 0, waitingPaise: 0 } })} />,
    );
    expect(button(money.refundNow)).toBeNull();
    expect(button(money.askForApproval)).not.toBeNull();
    expect(screen.getByText(money.aloneUsed)).toBeTruthy();
  });

  it('says that a waiting request holds its money', () => {
    const value = account({
      refundablePaise: 0,
      refundAlone: { limitPaise: null, maxPaise: 0, waitingPaise: 100_000 },
    });
    render(<Charges value={value} />);
    expect(button(money.refundNow)).toBeNull();
    expect(button(money.askForApproval)).toBeNull();
    expect(
      screen.getByText(fill(money.waitingHolds, { amount: formatPaise(100_000) })),
    ).toBeTruthy();
  });

  it('marks a refund made by one person', () => {
    const value = account({
      refundRequests: [
        {
          id: 'rr-1',
          amountPaise: 5_000,
          reason: 'Going home',
          status: 'APPROVED',
          at: '2026-11-23T05:00:00.000Z',
          by: 'Meera Nair',
          decidedAt: '2026-11-23T05:00:00.000Z',
          decidedBy: 'Meera Nair',
          decisionNote: null,
          refundNumber: '2627/1',
          direct: true,
        },
      ],
    });
    render(<Charges value={value} />);
    expect(screen.getByText(money.onePerson)).toBeTruthy();
  });
});

describe('the Refund now window', () => {
  const value = account({
    refundAlone: { limitPaise: 60_000, maxPaise: 60_000, waitingPaise: 0 },
  });
  const split = {
    ok: true,
    data: {
      amountPaise: 60_000,
      lines: [{ modeCode: 'UPI', modeName: 'UPI', requiresReference: true, amountPaise: 60_000 }],
    },
  };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /** The split for its address; the account (read again after a change) for any other. */
  const answers = (result: object) =>
    get.mockImplementation(async (path: string) =>
      path.includes('refund-now') ? result : { ok: true, data: value },
    );

  const open = async () => {
    render(<Charges value={value} />);
    fireEvent.click(screen.getByRole('button', { name: money.refundNow }));
    await act(async () => {
      jest.advanceTimersByTime(1_000);
    });
    return screen.getByRole('dialog');
  };
  const submit = async (dialog: HTMLElement) => {
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: money.refundNowSubmit }));
    });
  };

  it('shows how it goes back, asks for the reference and sends what was shown with one key', async () => {
    answers(split);
    const dialog = await open();
    expect(get).toHaveBeenCalledWith(
      'admissions/adm-1/refund-now?amountPaise=60000',
      expect.anything(),
    );
    await submit(dialog);
    expect(send).not.toHaveBeenCalled();
    const reference = screen.getByLabelText(
      fill(staffCopy.ipd.approvals.reference, { mode: 'UPI' }),
    );
    expect(lineOf(reference)).toBe(staffCopy.ipd.fieldErrors.reference);
    fireEvent.change(reference, { target: { value: 'R-7' } });
    fireEvent.change(screen.getByLabelText(req(money.refundReason)), {
      target: { value: 'Going home' },
    });
    await submit(dialog);
    expect(send).toHaveBeenCalledWith('POST', 'admissions/adm-1/refund-now', {
      amountPaise: 60_000,
      reason: 'Going home',
      lines: [{ modeCode: 'UPI', amountPaise: 60_000 }],
      references: { UPI: 'R-7' },
      idempotencyKey: expect.any(String),
    });
  });

  it('never sends a split of another amount, and refuses more than may be refunded alone', async () => {
    answers(split);
    const dialog = await open();
    fireEvent.change(screen.getByLabelText(req(money.refundReason)), { target: { value: 'x' } });
    const amount = screen.getByLabelText(req(money.refundAmount));
    fireEvent.change(amount, { target: { value: '601' } });
    await submit(dialog);
    expect(lineOf(amount)).toBe(fill(money.aloneAbove, { amount: formatPaise(60_000) }));
    // a smaller amount: the old split is gone until the new one is read
    fireEvent.change(amount, { target: { value: '500' } });
    await submit(dialog);
    expect(send).not.toHaveBeenCalled();
    expect(banner(dialog)).toBe(money.splitWait);
  });

  it('says why the server would not split it', async () => {
    answers({ ok: false, status: 409, code: 'IPD_CONFLICT', reason: 'REFUND_ABOVE_ALONE_LIMIT' });
    const dialog = await open();
    expect(dialog.textContent).toContain(staffCopy.ipd.errors.conflicts.REFUND_ABOVE_ALONE_LIMIT);
  });
});

describe('the approvals screen', () => {
  it('marks what one person refunded', () => {
    const list: RefundList = {
      counts: { waiting: 0, approvedThisMonth: 1, rejectedThisMonth: 0 },
      waiting: [],
      decided: [
        {
          id: 'rr-9',
          admissionId: 'adm-1',
          ipNumber: '2026/0001',
          patientName: 'Suresh Patil',
          amountPaise: 5_000,
          reason: 'Going home',
          status: 'APPROVED',
          requestedAt: '2026-11-23T05:00:00.000Z',
          requestedBy: 'Meera Nair',
          decidedAt: '2026-11-23T05:00:00.000Z',
          decidedBy: 'Meera Nair',
          decisionNote: null,
          refundNumber: '2627/1',
          direct: true,
        },
      ],
    };
    render(<ApprovalsScreen initial={list} initialErrorCode={null} />);
    expect(screen.getByText(staffCopy.ipd.approvals.onePerson)).toBeTruthy();
  });
});

describe('the refund alone limit box', () => {
  const save = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: limitCopy.save }));
    });
  };

  it('is edited by the Super Admin: an empty box removes it, 0 is never, a wrong amount is refused', async () => {
    const saved = jest.fn();
    render(<RefundLimitCard limit={{ limitPaise: 50_000, canEdit: true }} onSaved={saved} />);
    const box = screen.getByLabelText(limitCopy.amount) as HTMLInputElement;
    expect(box.value).toBe('500.00');
    fireEvent.change(box, { target: { value: 'abc' } });
    await save();
    expect(send).not.toHaveBeenCalled();
    expect(lineOf(box)).toBe(staffCopy.ipd.fieldErrors.amountInvalid);
    for (const [typed, limitPaise] of [
      ['', null],
      ['0', 0],
      ['1500.50', 150_050],
    ] as const) {
      fireEvent.change(box, { target: { value: typed } });
      await save();
      expect(send).toHaveBeenLastCalledWith('PUT', 'settings/refund-limit', { limitPaise });
    }
    expect(saved).toHaveBeenCalledTimes(3);
  });

  it('is only read by an Admin', () => {
    const { unmount } = render(
      <RefundLimitCard limit={{ limitPaise: null, canEdit: false }} onSaved={jest.fn()} />,
    );
    expect(screen.getByText(limitCopy.none)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    render(<RefundLimitCard limit={{ limitPaise: 0, canEdit: false }} onSaved={jest.fn()} />);
    expect(screen.getByText(limitCopy.never)).toBeTruthy();
  });
});

describe('what waits, on the dashboards and in the bell', () => {
  const counts: IpdCounts = {
    bedsInUse: 0,
    free: 0,
    cleaning: 0,
    admittedToday: 0,
    waiting: 0,
    admissionsByDay: [],
    refundsToApprove: 2,
    discountsAboveCharges: 1,
    discountAdmissions: [{ id: 'adm-7', ipNumber: '2026/0007' }],
    visitsWithoutFee: 3,
  };

  it('lists them on the IPD dashboard, each with where to do it', () => {
    const copy = staffCopy.ipd.dashboard;
    render(
      <IpdDashboard counts={counts} rooms={null} subtitle="x" canAdmit={false} canReadAdmissions />,
    );
    const table = within(screen.getByRole('table', { name: copy.todo }));
    for (const line of [
      fill(copy.refundsLine, { n: '2' }),
      fill(copy.discountsLine, { n: '1' }),
      fill(copy.visitFeesLine, { n: '3' }),
    ]) {
      expect(table.getByText(line)).toBeTruthy();
    }
    expect(table.getByRole('link', { name: '2026/0007' }).getAttribute('href')).toBe(
      '/app/ipd/admissions/adm-7',
    );
    expect(table.getByRole('link', { name: copy.openSetup }).getAttribute('href')).toBe(
      IPD_SETUP_HREF,
    );
  });

  it('lists them on the Home dashboard', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        sections: { money: false, queue: false, vitals: false, doctor: false, approvals: false },
        today: { registrations: 0, visits: 0, waiting: 0, completed: 0 },
        trend: [],
        paymentMix: [],
        topDoctors: [],
        vitals: null,
        doctor: null,
        pendingApprovals: null,
        ipd: {
          refundsToApprove: 2,
          cancellationsToApprove: 4,
          discountsAboveCharges: 1,
          visitsWithoutFee: 3,
        },
      }),
    }) as unknown as typeof fetch;
    const copy = staffCopy.dashboard.attention;
    render(<DashboardInsights />);
    for (const [text, href] of [
      [copy.depositRefunds.replace('{n}', '2'), '/app/ipd/refunds'],
      [copy.cancellations.replace('{n}', '4'), '/app/ipd/refunds'],
      [copy.discountsAbove.replace('{n}', '1'), '/app/ipd'],
      [copy.visitsWithoutFee.replace('{n}', '3'), IPD_SETUP_HREF],
    ] as const) {
      const item = (await screen.findByText(text)).closest('li')!;
      expect(within(item).getByRole('link').getAttribute('href')).toBe(href);
    }
    global.fetch = originalFetch;
  });

  it('asks the bell only for the kinds a person may act on, with the Inpatient module on', () => {
    const all = ['ipd.refunds.approve', 'ipd.discounts.approve', 'ipd.setup.write'];
    expect(notificationIdsFor(all, ['IPD'])).toEqual([
      'ipdRefunds',
      'ipdCancellations',
      'ipdDiscounts',
      'ipdVisitFees',
    ]);
    expect(notificationIdsFor(all, ['OPD'])).toEqual([]);
    expect(notificationIdsFor(['ipd.refunds.approve'], ['IPD'])).toEqual(['ipdRefunds']);
    // each asks a route the web server lets through
    for (const source of NOTIFICATION_SOURCES.filter((s) => s.module === 'IPD')) {
      const path = source.endpoint.replace('/api/staff/ipd/', '').split('/');
      expect(isAllowedIpdCall('GET', path)).not.toBeNull();
    }
  });

  it('lets the new calls through, and only as listed', () => {
    expect(isAllowedIpdCall('GET', ['admissions', 'abc12345', 'refund-now'])?.query).toEqual([
      'amountPaise',
    ]);
    expect(isAllowedIpdCall('POST', ['admissions', 'abc12345', 'refund-now'])).not.toBeNull();
    expect(isAllowedIpdCall('PUT', ['settings', 'refund-limit'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['waiting', 'refunds'])).toBeNull();
  });
});
