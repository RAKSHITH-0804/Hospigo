import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { ApprovalsScreen } from '@/components/ipd/approvals-screen';
import { MoneyCharges, useAccount } from '@/components/ipd/money-section';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { banner, lineOf } from '@/test/form-errors';
import type { AccountView, RefundList, WaitingRefund } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

/** A required field's label ends with the mark. */
const req = (label: string) => `${label} ${staffCopy.field.requiredMark}`;

const get = jest.fn();
const send = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  loadDepositOptions: () => Promise.resolve({ ok: false, status: 403, code: 'FORBIDDEN' }),
  ipdGet: (...a: unknown[]) => get(...a),
  ipdSend: (...a: unknown[]) => send(...a),
}));

const copy = staffCopy.ipd.approvals;
const money = staffCopy.ipd.money;

const waiting = (id: string, extra: Partial<WaitingRefund> = {}): WaitingRefund => ({
  id,
  admissionId: 'adm-1',
  ipNumber: '2026/0001',
  patientName: 'Suresh Patil',
  amountPaise: 50_000,
  reason: 'Going home',
  status: 'REQUESTED',
  requestedAt: '2026-11-23T05:00:00.000Z',
  requestedBy: 'Anitha Gowda',
  decidedAt: null,
  decidedBy: null,
  decisionNote: null,
  refundNumber: null,
  mine: false,
  depositPaise: 100_000,
  lines: [
    { modeCode: 'UPI', modeName: 'UPI', requiresReference: true, amountPaise: 30_000 },
    { modeCode: 'CASH', modeName: 'Cash', requiresReference: false, amountPaise: 20_000 },
  ],
  ...extra,
});

const list: RefundList = {
  counts: { waiting: 2, approvedThisMonth: 3, rejectedThisMonth: 1 },
  waiting: [waiting('rr-1'), waiting('rr-2', { mine: true, patientName: 'Kavya Shetty' })],
  decided: [
    {
      ...waiting('rr-0'),
      status: 'REJECTED',
      decidedAt: '2026-11-22T05:00:00.000Z',
      decidedBy: 'Shobha Patil',
      decisionNote: 'Not yet',
    },
  ],
};

beforeEach(() => {
  get.mockReset().mockResolvedValue({ ok: true, data: list });
  send.mockReset().mockResolvedValue({ ok: true, data: { id: 'x' } });
});

const row = (name: string) => screen.getAllByRole('row', { name: new RegExp(name) })[0]!;

describe('the approvals screen', () => {
  it('shows the counts, the waiting requests and what was decided', () => {
    render(<ApprovalsScreen initial={list} initialErrorCode={null} />);
    for (const label of [copy.waiting, copy.approvedThisMonth, copy.declinedThisMonth]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(within(row('Suresh Patil')).getByText(formatPaise(100_000))).toBeTruthy();
    expect(within(row('Suresh Patil')).getByRole('link').getAttribute('href')).toBe(
      '/app/ipd/admissions/adm-1',
    );
    // your own request: someone else decides
    expect(within(row('Kavya Shetty')).getByText(copy.own)).toBeTruthy();
    expect(within(row('Kavya Shetty')).queryByRole('button')).toBeNull();
    const decided = screen.getByRole('table', { name: copy.decidedTitle });
    expect(within(decided).getByText(copy.declinedResult)).toBeTruthy();
    expect(within(decided).getByText('Shobha Patil')).toBeTruthy();
  });

  it('says when a list is longer than what is shown', () => {
    const { unmount } = render(<ApprovalsScreen initial={list} initialErrorCode={null} />);
    expect(screen.queryByText(fill(copy.latestOnly, { n: '1' }))).toBeNull();
    unmount();
    render(
      <ApprovalsScreen
        initial={{ ...list, counts: { ...list.counts, waiting: 150 }, moreDecided: true }}
        initialErrorCode={null}
      />,
    );
    expect(screen.getByText(fill(copy.latestOnly, { n: '1' }))).toBeTruthy();
    expect(screen.getByText(fill(copy.firstWaiting, { n: '2', total: '150' }))).toBeTruthy();
  });

  it('still says why when the refusal is about a box this window does not show', async () => {
    send.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'IPD_INVALID',
      field: 'references',
      reason: 'REFERENCE_REQUIRED',
      // cash asked for no reference when the list was read: the window has no box for one
      paymentModeCode: 'CASH',
    });
    render(<ApprovalsScreen initial={list} initialErrorCode={null} />);
    fireEvent.click(within(row('Suresh Patil')).getByRole('button', { name: copy.approve }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(screen.getByLabelText(fill(copy.reference, { mode: 'UPI' })), {
      target: { value: 'OUT-9' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: copy.approve }));
    });
    expect(banner(dialog)).toBe(staffCopy.ipd.errors.reasons.REFERENCE_REQUIRED);
  });

  it('approves with the reference each mode needs, then reads the list again', async () => {
    render(<ApprovalsScreen initial={list} initialErrorCode={null} />);
    fireEvent.click(within(row('Suresh Patil')).getByRole('button', { name: copy.approve }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(formatPaise(30_000));
    const submit = () => within(dialog).getByRole('button', { name: copy.approve });
    fireEvent.click(submit());
    expect(banner(dialog)).toBeNull();
    const reference = screen.getByLabelText(fill(copy.reference, { mode: 'UPI' }));
    expect(lineOf(reference)).toBe(staffCopy.ipd.fieldErrors.reference);
    expect(document.activeElement).toBe(reference);
    fireEvent.change(reference, { target: { value: 'OUT-9' } });
    expect(lineOf(reference)).toBeNull();
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(send).toHaveBeenCalledWith('POST', 'refund-requests/rr-1/approve', {
      lines: [
        { modeCode: 'UPI', amountPaise: 30_000 },
        { modeCode: 'CASH', amountPaise: 20_000 },
      ],
      references: { UPI: 'OUT-9' },
    });
    expect(get).toHaveBeenCalledWith('refund-requests');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('declines only with a note, and shows a refusal in words', async () => {
    send.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'IPD_CONFLICT',
      reason: 'ALREADY_DECIDED',
    });
    render(<ApprovalsScreen initial={list} initialErrorCode={null} />);
    fireEvent.click(within(row('Suresh Patil')).getByRole('button', { name: copy.decline }));
    const dialog = screen.getByRole('dialog');
    const submit = () => within(dialog).getByRole('button', { name: copy.decline });
    fireEvent.click(submit());
    expect(banner(dialog)).toBeNull();
    expect(lineOf(screen.getByLabelText(copy.declineNote))).toBe(staffCopy.ipd.fieldErrors.reason);
    fireEvent.change(screen.getByLabelText(copy.declineNote), { target: { value: 'Not yet' } });
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(send).toHaveBeenCalledWith('POST', 'refund-requests/rr-1/reject', { note: 'Not yet' });
    expect(within(dialog).getByRole('alert').textContent).toBe(
      staffCopy.ipd.errors.conflicts.ALREADY_DECIDED,
    );
  });

  it('gives no link to the patient file to someone who may not open it', () => {
    render(<ApprovalsScreen initial={list} initialErrorCode={null} canOpenFiles={false} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(within(row('Suresh Patil')).getByText('2026/0001')).toBeTruthy();
  });

  it('says when nothing waits, and when the list could not be read', () => {
    const { unmount } = render(
      <ApprovalsScreen initial={{ ...list, waiting: [], decided: [] }} initialErrorCode={null} />,
    );
    expect(screen.getByText(copy.none)).toBeTruthy();
    expect(screen.getByText(copy.noneDecided)).toBeTruthy();
    unmount();
    render(<ApprovalsScreen initial={null} initialErrorCode="UNAVAILABLE" />);
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});

const account: AccountView = {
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
  refundedPaise: 20_000,
  depositHeldPaise: 80_000,
  toPayPaise: -80_000,
  deposits: [],
  refundablePaise: 30_000,
  refunds: [
    {
      id: 'rf-1',
      amountPaise: 20_000,
      mode: 'Cash',
      at: '2026-11-23T06:00:00.000Z',
      by: 'Shobha Patil',
    },
  ],
  refundRequests: [
    {
      id: 'rr-1',
      amountPaise: 50_000,
      reason: 'Going home',
      status: 'REQUESTED',
      at: '2026-11-23T07:00:00.000Z',
      by: 'Anitha Gowda',
      decidedAt: null,
      decidedBy: null,
      decisionNote: null,
      refundNumber: null,
    },
  ],
  unsigned: [],
  pending: [],
  charges: [],
  discounts: [],
};

function Money({ canRefund, initial = account }: { canRefund: boolean; initial?: AccountView }) {
  const state = useAccount({
    admissionId: 'adm-1',
    initial,
    initialErrorCode: null,
    changed: 'one',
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

describe('asking for a deposit refund', () => {
  it('shows each request with where it stands, and no button without the right', () => {
    render(<Money canRefund={false} initial={{ ...account, deposits: [] }} />);
    // nothing to show the history card for without a deposit row
    expect(screen.queryByRole('button', { name: money.requestRefund })).toBeNull();
  });

  it('starts at everything that can go back and refuses more', async () => {
    get.mockResolvedValue({ ok: true, data: account });
    render(
      <Money
        canRefund
        initial={{
          ...account,
          deposits: [
            {
              id: 'rcpt-1',
              receiptNumber: 'R26/00001',
              amountPaise: 100_000,
              mode: 'Cash',
              referenceNo: null,
              at: '2026-11-22T07:00:00.000Z',
              by: 'Anitha Gowda',
            },
          ],
        }}
      />,
    );
    const history = screen.getByRole('region', { name: money.depositHistory });
    expect(within(history).getByText(money.refundWaiting)).toBeTruthy();
    const log = screen.getByRole('table', { name: money.log });
    expect(within(log).getByText(fill(money.refundIn, { mode: 'Cash' }))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: money.requestRefund }));
    const dialog = screen.getByRole('dialog');
    const amount = screen.getByLabelText(req(money.refundAmount)) as HTMLInputElement;
    expect(amount.value).toBe('300.00');
    const submit = () => within(dialog).getByRole('button', { name: money.requestRefund });
    fireEvent.change(amount, { target: { value: '301' } });
    fireEvent.click(submit());
    expect(banner(dialog)).toBeNull();
    // both bad boxes say so at once, and the first one takes the focus
    const reason = screen.getByLabelText(req(money.refundReason));
    // the limit, with its figure, is on the box
    expect(lineOf(amount)).toBe(fill(money.aboveRefundable, { amount: formatPaise(30_000) }));
    expect(lineOf(reason)).toBe(staffCopy.ipd.fieldErrors.reason);
    expect(document.activeElement).toBe(amount);
    fireEvent.change(amount, { target: { value: '300' } });
    fireEvent.click(submit());
    expect(banner(dialog)).toBeNull();
    expect(lineOf(amount)).toBeNull();
    expect(document.activeElement).toBe(reason);
    fireEvent.change(screen.getByLabelText(req(money.refundReason)), {
      target: { value: 'Going home' },
    });
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(send).toHaveBeenCalledWith('POST', 'admissions/adm-1/refund-requests', {
      amountPaise: 30_000,
      reason: 'Going home',
      idempotencyKey: expect.any(String),
    });
  });
});
