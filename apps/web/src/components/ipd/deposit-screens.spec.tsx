import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdmissionsList } from '@/components/ipd/admissions-list';
import { DepositReceiptSheet } from '@/components/ipd/deposit-receipt';
import { MoneyCharges, useAccount } from '@/components/ipd/money-section';
import { NewAdmissionScreen } from '@/components/ipd/new-admission';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { banner, banners, lineOf } from '@/test/form-errors';
import type { AccountView, AdmissionList, DepositOptions } from '@/lib/ipd/types';
import { billTypeLabel } from '@/lib/opd/bill-type-label';
import { fill } from '@/lib/opd/clinical-format';

const get = jest.fn();
const send = jest.fn();
const options = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  loadDepositOptions: () => options(),
  loadRoomRates: () => Promise.resolve({ ok: false, status: 403, code: 'FORBIDDEN' }),
  loadRooms: () => Promise.resolve({ ok: false, status: 403, code: 'FORBIDDEN' }),
  ipdGet: (...a: unknown[]) => get(...a),
  ipdSend: (...a: unknown[]) => send(...a),
}));
const patients = jest.fn();
jest.mock('@/lib/patients/client', () => ({
  ...jest.requireActual('@/lib/patients/client'),
  patientsApi: (...a: unknown[]) => patients(...a),
}));
const print = jest.fn();
jest.mock('@/lib/print/direct-print', () => ({
  ...jest.requireActual('@/lib/print/direct-print'),
  printDirect: (path: string) => {
    print(path);
    return Promise.resolve({ ok: true });
  },
}));
const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh: jest.fn(), back: jest.fn() }),
  usePathname: () => '/app/ipd',
}));

const copy = staffCopy.ipd;

const modes: DepositOptions = {
  modes: [
    { code: 'CASH', name: 'Cash', requiresReference: false },
    { code: 'UPI', name: 'UPI', requiresReference: true },
  ],
  suggestedPaise: 500_000,
  suggestedSurgeryPaise: 2_000_000,
};

const account: AccountView = {
  open: true,
  admittedOn: '2026-11-22',
  today: '2026-11-24',
  postedPaise: 180_000,
  pendingPaise: 0,
  chargesPaise: 180_000,
  discountPaise: 0,
  balancePaise: 180_000,
  discountAboveCharges: false,
  billAlertPaise: 0,
  billAlert: false,
  depositPaise: 1_000_000,
  refundedPaise: 0,
  depositHeldPaise: 1_000_000,
  toPayPaise: -820_000,
  deposits: [
    {
      id: 'rcpt-1',
      receiptNumber: 'R26/00001',
      amountPaise: 1_000_000,
      mode: 'Cash',
      referenceNo: null,
      at: '2026-11-22T07:00:00.000Z',
      by: 'Anitha Gowda',
    },
  ],
  refundablePaise: 1_000_000,
  refunds: [],
  refundRequests: [],
  unsigned: [],
  pending: [],
  charges: [],
  discounts: [],
};

function Money({ canCollect }: { canCollect: boolean }) {
  const state = useAccount({
    admissionId: 'adm-1',
    initial: account,
    initialErrorCode: null,
    changed: 'one',
  });
  return (
    <MoneyCharges
      admissionId="adm-1"
      state={state}
      canWrite={false}
      canApprove={false}
      canCollect={canCollect}
    />
  );
}

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  get.mockReset().mockResolvedValue({ ok: true, data: account });
  send.mockReset().mockResolvedValue({ ok: true, data: { id: 'rcpt-2' } });
  options.mockReset().mockResolvedValue({ ok: true, data: modes });
  print.mockReset();
  push.mockReset();
});

describe('deposits on a patient file', () => {
  it('lists each deposit with its receipt and what is left over; no buttons without the right', () => {
    render(<Money canCollect={false} />);
    const bill = screen.getByRole('region', { name: copy.money.billSoFar });
    expect(within(bill).getByText(copy.money.leftOver)).toBeTruthy();
    expect(within(bill).getByText(formatPaise(820_000))).toBeTruthy();
    const history = screen.getByRole('region', { name: copy.money.depositHistory });
    expect(history.textContent).toContain('R26/00001');
    expect(history.textContent).toContain('Anitha Gowda');
    expect(screen.queryByRole('button', { name: copy.money.takeDeposit })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.money.printReceipt })).toBeNull();
    const log = screen.getByRole('table', { name: copy.money.log });
    expect(within(log).getByText(fill(copy.money.depositIn, { mode: 'Cash' }))).toBeTruthy();
  });

  it('takes a deposit in whole paise after saying what is missing, then prints its receipt', async () => {
    render(<Money canCollect />);
    fireEvent.click(screen.getByRole('button', { name: copy.money.takeDeposit }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByLabelText(copy.deposit.amount);
    expect(dialog.textContent).toContain(
      fill(copy.deposit.suggestedIpd, { amount: formatPaise(500_000) }),
    );
    const submit = () => within(dialog).getByRole('button', { name: copy.deposit.submit });
    fireEvent.click(submit());
    expect(banner(dialog)).toBeNull();
    expect(lineOf(within(dialog).getByLabelText(copy.deposit.amount))).toBe(
      copy.fieldErrors.amount,
    );
    type(copy.deposit.amount, '2500.50');
    type(copy.deposit.mode, 'UPI');
    fireEvent.click(submit());
    expect(banner(dialog)).toBeNull();
    const reference = within(dialog).getByLabelText(copy.deposit.reference);
    expect(lineOf(reference)).toBe(copy.fieldErrors.reference);
    expect(document.activeElement).toBe(reference);
    type(copy.deposit.reference, ' TXN 7 ');
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('POST', 'admissions/adm-1/deposits', {
      amountPaise: 250_050,
      paymentModeCode: 'UPI',
      referenceNo: 'TXN 7',
      idempotencyKey: expect.any(String),
    });
    expect(print).toHaveBeenCalledWith('/print/ipd/receipts/rcpt-2');
    await waitFor(() => expect(get).toHaveBeenCalledWith('admissions/adm-1/account'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps a refused deposit in the window and prints nothing', async () => {
    send.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'IPD_CONFLICT',
      reason: 'ADMISSION_CLOSED',
    });
    render(<Money canCollect />);
    fireEvent.click(screen.getByRole('button', { name: copy.money.takeDeposit }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByLabelText(copy.deposit.amount);
    type(copy.deposit.amount, '100');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: copy.deposit.submit }));
    });
    expect(within(dialog).getByRole('alert').textContent).toBe(
      copy.errors.conflicts.ADMISSION_CLOSED,
    );
    expect(print).not.toHaveBeenCalled();
  });
});

describe('the deposit on New admission', () => {
  const patient = {
    id: 'p-7',
    uhid: '2627/00007',
    name: 'Mahesh Hegde',
    gender: 'M',
    ageYears: 40,
    phone: '9000000002',
  };

  async function fillIn() {
    render(
      <NewAdmissionScreen
        doctors={[{ id: 'd-1', name: 'Dr. Prakash Rao', department: null }]}
        canAllot={false}
        canRegister={false}
        canCollect
      />,
    );
    jest.useFakeTimers();
    patients.mockResolvedValue({ ok: true, data: { items: [patient] } });
    fireEvent.change(screen.getByLabelText(copy.admit.search), { target: { value: 'Mahesh' } });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(300);
    });
    jest.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: /Mahesh Hegde/ }));
    // a required field's label ends with its mark
    type(RegExp(`^${copy.admit.consultant.replace(/[()]/g, '\\$&')}`), 'd-1');
    type(RegExp(`^${copy.admit.reason}`), 'Fever');
    await screen.findByLabelText(copy.deposit.amount);
  }
  const save = () =>
    act(async () => {
      fireEvent.click(screen.getByRole('button', { name: copy.admit.withoutBed }));
    });

  it('admits first and then takes the deposit', async () => {
    send
      .mockResolvedValueOnce({ ok: true, data: { id: 'adm-9' } })
      .mockResolvedValueOnce({ ok: true, data: { id: 'rcpt-9' } });
    await fillIn();
    type(copy.deposit.amount, '5000');
    const summary = screen.getByRole('region', { name: copy.admit.summaryTitle });
    expect(within(summary).getByText(formatPaise(500_000))).toBeTruthy();
    await save();
    expect(send.mock.calls.map((c) => c[1])).toEqual(['admissions', 'admissions/adm-9/deposits']);
    expect(send.mock.calls[1]![2]).toMatchObject({ amountPaise: 500_000, paymentModeCode: 'CASH' });
    expect(push).toHaveBeenCalledWith('/app/ipd/admissions/adm-9');
  });

  it('checks the deposit before anyone is admitted', async () => {
    await fillIn();
    type(copy.deposit.amount, 'abc');
    await save();
    expect(banner()).toBe(copy.money.needAmount);
    expect(lineOf(screen.getByLabelText(copy.deposit.amount))).toBe(copy.fieldErrors.amountInvalid);
    expect(send).not.toHaveBeenCalled();
  });

  it('clears a typed deposit when another patient is chosen', async () => {
    await fillIn();
    type(copy.deposit.amount, '5000');
    type(copy.deposit.mode, 'UPI');
    type(copy.deposit.reference, 'TXN 1');
    fireEvent.click(screen.getByRole('button', { name: copy.admit.change }));
    jest.useFakeTimers();
    patients.mockResolvedValue({
      ok: true,
      data: { items: [{ ...patient, id: 'p-8', name: 'Kavya Shetty' }] },
    });
    fireEvent.change(screen.getByLabelText(copy.admit.search), { target: { value: 'Kavya' } });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(300);
    });
    jest.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: /Kavya Shetty/ }));
    expect((screen.getByLabelText(copy.deposit.amount) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(copy.deposit.reference) as HTMLInputElement).value).toBe('');
  });

  const retry = () =>
    act(async () => {
      fireEvent.click(screen.getByRole('button', { name: copy.admit.depositRetry }));
    });
  const alerts = () => banners();

  it('keeps saying it does not know, once a try got no clear answer', async () => {
    send
      .mockResolvedValueOnce({ ok: true, data: { id: 'adm-9' } })
      .mockResolvedValueOnce({ ok: false, status: 503, code: 'UNAVAILABLE' })
      .mockResolvedValueOnce({ ok: false, status: 403, code: 'FORBIDDEN' })
      .mockResolvedValueOnce({ ok: false, status: 409, reason: 'REQUEST_KEY_REUSED' });
    await fillIn();
    type(copy.deposit.amount, '5000');
    await save();
    expect(alerts()[0]).toBe(copy.admit.depositUnknown);
    // a refusal before the deposit was looked at settles nothing
    await retry();
    expect(alerts()[0]).toBe(copy.admit.depositUnknown);
    // what is wrong with the box is still said
    type(copy.deposit.amount, '');
    await retry();
    expect(alerts()).toEqual([copy.admit.depositUnknown, copy.money.needAmount]);
    expect(lineOf(screen.getByLabelText(copy.deposit.amount))).toBe(copy.fieldErrors.amount);
    type(copy.deposit.amount, '6000');
    await retry();
    expect(alerts()).toEqual([copy.admit.depositUnknown]);
  });

  it('says a plainly refused deposit was not saved', async () => {
    send
      .mockResolvedValueOnce({ ok: true, data: { id: 'adm-9' } })
      .mockResolvedValueOnce({ ok: false, status: 409, reason: 'RULE_REFUSED' });
    await fillIn();
    type(copy.deposit.amount, '5000');
    await save();
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toContain(copy.admit.depositFailed.replace('{reason}', '').trim());
  });

  it('never admits twice when only the deposit failed', async () => {
    send
      .mockResolvedValueOnce({ ok: true, data: { id: 'adm-9' } })
      .mockResolvedValueOnce({ ok: false, status: 500, code: 'UNAVAILABLE' })
      .mockResolvedValueOnce({ ok: true, data: { id: 'rcpt-9' } });
    await fillIn();
    type(copy.deposit.amount, '5000');
    await save();
    expect(screen.queryByRole('button', { name: copy.admit.withoutBed })).toBeNull();
    expect(screen.getByRole('link', { name: copy.admit.openFile }).getAttribute('href')).toBe(
      '/app/ipd/admissions/adm-9',
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: copy.admit.depositRetry }));
    });
    expect(send.mock.calls.map((c) => c[1])).toEqual([
      'admissions',
      'admissions/adm-9/deposits',
      'admissions/adm-9/deposits',
    ]);
    // the same key both times: a deposit that did reach the server is not taken again
    expect((send.mock.calls[1]![2] as { idempotencyKey: string }).idempotencyKey).toBe(
      (send.mock.calls[2]![2] as { idempotencyKey: string }).idempotencyKey,
    );
    expect(push).toHaveBeenCalledWith('/app/ipd/admissions/adm-9');
  });
});

describe('deposits elsewhere', () => {
  const list: AdmissionList = {
    items: [
      {
        id: 'adm-1',
        ipNumber: '2026/0001',
        patientName: 'Suresh Patil',
        uhid: '2627/00001',
        consultantName: 'Dr. Prakash Rao',
        admittedAt: '2026-11-22T06:00:00.000Z',
        status: 'ADMITTED',
        insured: false,
        bed: null,
        depositPaise: 40_000,
      },
    ],
    total: 1,
    insuredInHospital: 0,
    depositsHeldPaise: 40_000,
    page: 1,
    pageSize: 25,
  };
  const show = (initial: AdmissionList) =>
    render(
      <AdmissionsList initial={initial} initialErrorCode={null} doctors={[]} categories={[]} />,
    );

  it('shows the deposit column and tile of the list only when the API sends money', () => {
    const { unmount } = show(list);
    expect(screen.getByText(copy.admissions.depositsHeld)).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: copy.admissions.deposit })).toBeTruthy();
    unmount();
    const { depositsHeldPaise: _held, ...plain } = list;
    show({ ...plain, items: plain.items.map(({ depositPaise: _own, ...i }) => i) });
    expect(screen.queryByText(copy.admissions.depositsHeld)).toBeNull();
    expect(screen.queryByRole('columnheader', { name: copy.admissions.deposit })).toBeNull();
  });

  it('prints the receipt with the number, amount, mode, patient and who took it', () => {
    const { container } = render(
      <DepositReceiptSheet
        receipt={{
          receiptNumber: 'R26/00001',
          at: '2026-11-22T07:00:00.000Z',
          amountPaise: 1_000_000,
          modes: [{ name: 'UPI', referenceNo: 'TXN 7' }],
          receivedBy: 'Anitha Gowda (Receptionist)',
          ipNumber: '2026/0001',
          patientName: 'Suresh Patil',
          uhid: '2627/00001',
          attenderName: 'Ramesh Patil',
          attenderRelation: 'Son',
        }}
        hospitalName="Nandavana Hospital"
        branchName="Hubballi"
        address=""
        contact=""
      />,
    );
    for (const text of [
      'R26/00001',
      formatPaise(1_000_000),
      'UPI',
      'TXN 7',
      'Ramesh Patil, Son',
      'Suresh Patil · IP number 2026/0001',
      'Anitha Gowda (Receptionist)',
      copy.receipt.note,
    ]) {
      expect(container.textContent).toContain(text);
    }
  });

  it('names the deposit group of the collection report', () => {
    expect(billTypeLabel('IPD_DEPOSIT')).toBe(staffCopy.opd.reports.billTypeIpdDeposit);
    expect(billTypeLabel('INVESTIGATION')).toBe(staffCopy.opd.reports.billTypeInvestigation);
    expect(billTypeLabel('OTHER_KIND', 'As sent')).toBe('As sent');
  });
});
