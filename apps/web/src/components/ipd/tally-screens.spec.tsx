import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IpdSetupScreen } from '@/components/ipd/ipd-setup';
import { MoneyCharges, useAccount } from '@/components/ipd/money-section';
import { TallySection } from '@/components/ipd/tally-section';
import { TallyToSign } from '@/components/ipd/tally-to-sign';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { banner, lineOf } from '@/test/form-errors';
import type { AccountView, IpdSetup, TallyView, UnsignedTally } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

const get = jest.fn();
const send = jest.fn();
const setupLoad = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  loadSetup: () => setupLoad(),
  ipdGet: (...a: unknown[]) => get(...a),
  ipdSend: (...a: unknown[]) => send(...a),
}));

const copy = staffCopy.ipd.tally;

const entry = (id: string, extra: Partial<TallyView['entries'][number]> = {}) => ({
  id,
  date: '2026-11-23',
  kind: 'VISIT' as const,
  itemName: null,
  quantity: 1,
  doctorId: 'doc-1',
  doctorName: 'Dr. Prakash Rao',
  enteredBy: 'Kavitha Nayak',
  enteredAt: '2026-11-23T05:00:00.000Z',
  reversesId: null,
  reason: null,
  reversedById: null,
  signed: null,
  mine: true,
  canSign: true,
  amountPaise: 30_000,
  ...extra,
});

const view: TallyView = {
  open: true,
  admittedOn: '2026-11-22',
  today: '2026-11-24',
  entries: [
    entry('t-1', {
      date: '2026-11-22',
      signed: { by: 'Dr. Prakash Rao', at: '2026-11-22T12:00:00.000Z' },
      canSign: false,
    }),
    entry('t-2'),
    entry('t-3', { kind: 'PROCEDURE', itemName: 'ECG', amountPaise: 20_000 }),
  ],
};

const moves = [{ from: '2026-11-22T06:00:00.000Z', bed: 'General, G1' }];

beforeEach(() => {
  get.mockReset().mockImplementation((path: string) =>
    Promise.resolve(
      path === 'doctors'
        ? {
            ok: true,
            data: { items: [{ id: 'doc-1', name: 'Dr. Prakash Rao', department: null }] },
          }
        : path === 'procedures'
          ? { ok: true, data: { items: [{ id: 'item-ecg', name: 'ECG', pricePaise: 20_000 }] } }
          : { ok: true, data: view },
    ),
  );
  send.mockReset().mockResolvedValue({ ok: true, data: { id: 'x' } });
});

async function showTally(canWrite = true, canSign = true) {
  const onChanged = jest.fn();
  render(
    <TallySection
      admissionId="adm-1"
      canWrite={canWrite}
      canSign={canSign}
      moves={moves}
      defaultDoctorId="doc-1"
      onChanged={onChanged}
    />,
  );
  await screen.findByRole('table', { name: copy.record });
  return onChanged;
}

describe('the billing tally of a patient file', () => {
  it('shows a row for each day with the bed move, signed or waiting, and the totals', async () => {
    await showTally();
    const table = screen.getByRole('table', { name: copy.record });
    expect(within(table).getByText(fill(copy.admittedTo, { bed: 'General, G1' }))).toBeTruthy();
    expect(within(table).getByText(copy.signed)).toBeTruthy();
    expect(within(table).getByText(copy.waiting)).toBeTruthy();
    const soFar = screen.getByRole('region', { name: copy.soFar });
    expect(soFar.textContent).toContain(`${copy.visitsSigned}${formatPaise(30_000)}`);
    expect(soFar.textContent).toContain(`${copy.waitingAmount}${formatPaise(50_000)}`);
  });

  it('writes a procedure with one key and reads the tally again', async () => {
    const onChanged = await showTally();
    await screen.findByRole('option', { name: /ECG/ });
    fireEvent.change(screen.getByLabelText(copy.what), { target: { value: 'item-ecg' } });
    fireEvent.change(screen.getByLabelText(copy.times), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    expect(banner(screen.getByRole('region', { name: copy.addTitle }))).toBe(copy.needTimes);
    expect(lineOf(screen.getByLabelText(copy.times))).toBe(staffCopy.ipd.fieldErrors.times);
    expect(document.activeElement).toBe(screen.getByLabelText(copy.times));
    fireEvent.change(screen.getByLabelText(copy.times), { target: { value: '2' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: copy.add }));
    });
    expect(send).toHaveBeenCalledWith('POST', 'admissions/adm-1/tally', {
      date: '2026-11-24',
      kind: 'PROCEDURE',
      doctorId: 'doc-1',
      quantity: 2,
      chargeItemId: 'item-ecg',
      idempotencyKey: expect.any(String),
    });
    expect(onChanged).toHaveBeenCalled();
  });

  it('does not get stuck when a saved entry got no reply', async () => {
    send
      .mockResolvedValueOnce({ ok: false, status: 503, code: 'UNAVAILABLE' })
      .mockResolvedValueOnce({ ok: false, status: 409, reason: 'REQUEST_KEY_REUSED' })
      .mockResolvedValueOnce({ ok: true, data: { id: 'x' } });
    await showTally();
    await screen.findByRole('option', { name: /ECG/ });
    const press = () =>
      act(async () => {
        fireEvent.click(screen.getByRole('button', { name: copy.add }));
      });
    const reads = () => get.mock.calls.filter((c) => c[0] === 'admissions/adm-1/tally').length;
    const before = reads();
    await press();
    // read again: the entry may be there
    expect(reads()).toBe(before + 1);
    fireEvent.change(screen.getByLabelText(copy.what), { target: { value: 'item-ecg' } });
    await press();
    expect(screen.getByRole('alert').textContent).toBe(copy.earlierSaved);
    await press();
    const keys = send.mock.calls.map((c) => (c[2] as { idempotencyKey: string }).idempotencyKey);
    // the same key after no reply, a new one once the server says the old one was used
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it('signs the oldest day shown, or everything shown, and nothing else', async () => {
    await showTally(false, true);
    expect(screen.queryByRole('button', { name: copy.add })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: fill(copy.signDay, { date: '23 Nov' }) }));
    });
    expect(send).toHaveBeenLastCalledWith('POST', 'tally/sign', { entryIds: ['t-2', 't-3'] });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: copy.signAll }));
    });
    expect(send).toHaveBeenLastCalledWith('POST', 'tally/sign', { entryIds: ['t-2', 't-3'] });
  });

  it('signs a take back only on its own button, never with the others', async () => {
    get.mockResolvedValue({
      ok: true,
      data: {
        ...view,
        entries: [
          entry('t-1', {
            signed: { by: 'Dr. Prakash Rao', at: '2026-11-23T12:00:00.000Z' },
            canSign: false,
            reversedById: 't-9',
          }),
          entry('t-2'),
          entry('t-9', { reversesId: 't-1', reason: 'Wrong patient', amountPaise: undefined }),
        ],
      },
    });
    await showTally(false, true);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: copy.signAll }));
    });
    expect(send).toHaveBeenLastCalledWith('POST', 'tally/sign', { entryIds: ['t-2'] });
    const takeBacks = screen.getByRole('region', { name: copy.takeBacksTitle });
    expect(takeBacks.textContent).toContain('Wrong patient');
    await act(async () => {
      fireEvent.click(within(takeBacks).getByRole('button', { name: copy.signTakeBack }));
    });
    expect(send).toHaveBeenLastCalledWith('POST', 'tally/sign', { entryIds: ['t-9'] });
  });

  const charged = (extra: Partial<TallyView['entries'][number]> = {}) =>
    entry('t-1', {
      signed: { by: 'Dr. Prakash Rao', at: '2026-11-23T12:00:00.000Z' },
      canSign: false,
      ...extra,
    });

  it('lets an Admin take a charged entry off without the doctor, only with a reason', async () => {
    get.mockResolvedValue({
      ok: true,
      data: { ...view, entries: [charged({ canTakeBack: true }), entry('t-2')] },
    });
    const onChanged = await showTally(false, false);
    // only the charged entry is offered
    const offered = screen.getAllByRole('button', { name: /off the bill/ });
    expect(offered).toHaveLength(1);
    fireEvent.click(offered[0]!);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(copy.takeOffText);
    const submit = () => within(dialog).getByRole('button', { name: copy.takeOff });
    fireEvent.click(submit());
    expect(banner(dialog)).toBe(staffCopy.ipd.money.needReason);
    expect(lineOf(within(dialog).getByLabelText(copy.reason))).toBe(
      staffCopy.ipd.fieldErrors.reason,
    );
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(copy.reason), {
      target: { value: 'Doctor has left' },
    });
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(send).toHaveBeenCalledWith('POST', 'tally/t-1/take-back', {
      reason: 'Doctor has left',
      idempotencyKey: expect.any(String),
    });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('says who took a charge off without the doctor, and why', async () => {
    get.mockResolvedValue({
      ok: true,
      data: {
        ...view,
        entries: [
          charged({ reversedById: 't-9' }),
          entry('t-9', {
            reversesId: 't-1',
            reason: 'Written twice',
            amountPaise: undefined,
            canSign: false,
            signed: {
              by: 'Anita Menon',
              at: '2026-11-24T05:00:00.000Z',
              byAdmin: true,
              reason: 'Doctor has left',
            },
          }),
        ],
      },
    });
    await showTally(true, false);
    const table = screen.getByRole('table', { name: copy.record });
    expect(table.textContent).toContain(
      fill(copy.takenOff, { name: 'Anita Menon', reason: 'Doctor has left' }),
    );
    expect(screen.queryByRole('button', { name: /off the bill|Take back/ })).toBeNull();
  });

  it('takes an entry back only with a reason, and offers no signing without the right', async () => {
    await showTally(true, false);
    expect(screen.queryByRole('button', { name: copy.signAll })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /Take back/ })[0]!);
    const dialog = screen.getByRole('dialog');
    const submit = () => within(dialog).getByRole('button', { name: copy.reverse });
    fireEvent.click(submit());
    expect(banner(dialog)).toBe(staffCopy.ipd.money.needReason);
    expect(lineOf(within(dialog).getByLabelText(copy.reason))).toBe(
      staffCopy.ipd.fieldErrors.reason,
    );
    fireEvent.change(within(dialog).getByLabelText(copy.reason), { target: { value: 'Twice' } });
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(send.mock.calls[0]![1]).toMatch(/^tally\/t-\d\/reverse$/);
    expect(send.mock.calls[0]![2]).toMatchObject({ reason: 'Twice' });
  });
});

const unsigned: UnsignedTally = {
  doctor: true,
  days: [
    {
      admissionId: 'adm-1',
      ipNumber: '2026/0001',
      patientName: 'Suresh Patil',
      bed: { bedId: 'b', wardName: 'G1', bedNo: 1, bedsInWard: 1, categoryName: 'General' },
      date: '2026-11-23',
      entries: [
        { id: 't-2', kind: 'VISIT', itemName: null, quantity: 1, reversal: false, reason: null },
        {
          id: 't-3',
          kind: 'PROCEDURE',
          itemName: 'ECG',
          quantity: 1,
          reversal: false,
          reason: null,
        },
      ],
    },
  ],
};

describe('the tally a doctor has to sign', () => {
  it('lists patient, bed, day and items, and signs that row', async () => {
    get.mockResolvedValue({ ok: true, data: { doctor: true, days: [] } });
    render(<TallyToSign initial={unsigned} initialErrorCode={null} canOpenFiles />);
    const table = screen.getByRole('table', { name: copy.toSignTitle });
    expect(table.textContent).toContain('1 visit, ECG');
    expect(table.textContent).toContain('23 Nov');
    await act(async () => {
      fireEvent.click(within(table).getByRole('button', { name: /Sign Suresh Patil/ }));
    });
    expect(send).toHaveBeenCalledWith('POST', 'tally/sign', { entryIds: ['t-2', 't-3'] });
    expect(await screen.findByText(copy.nothingToSign)).toBeTruthy();
  });

  it('says when not every unsigned entry is shown', () => {
    const { rerender } = render(
      <TallyToSign initial={unsigned} initialErrorCode={null} canOpenFiles />,
    );
    expect(screen.queryByText(copy.moreUnsigned)).toBeNull();
    rerender(
      <TallyToSign
        key="more"
        initial={{ ...unsigned, more: true }}
        initialErrorCode={null}
        canOpenFiles
      />,
    );
    expect(screen.getByText(copy.moreUnsigned)).toBeTruthy();
  });

  it('says that only a doctor signs, and shows no link without the right to open files', () => {
    const { unmount } = render(
      <TallyToSign initial={{ doctor: false, days: [] }} initialErrorCode={null} canOpenFiles />,
    );
    expect(screen.getByText(copy.notDoctor)).toBeTruthy();
    unmount();
    render(<TallyToSign initial={unsigned} initialErrorCode={null} canOpenFiles={false} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});

const account: AccountView = {
  open: true,
  admittedOn: '2026-11-22',
  today: '2026-11-24',
  postedPaise: 180_000 + 60_000 + 20_000,
  pendingPaise: 0,
  chargesPaise: 260_000,
  discountPaise: 0,
  balancePaise: 260_000,
  discountAboveCharges: false,
  billAlertPaise: 0,
  billAlert: false,
  depositPaise: 0,
  refundedPaise: 0,
  depositHeldPaise: 0,
  toPayPaise: 260_000,
  deposits: [],
  refundablePaise: 0,
  refunds: [],
  refundRequests: [],
  unsigned: [
    {
      id: 't-9',
      date: '2026-11-24',
      kind: 'PROCEDURE',
      itemName: 'ECG',
      doctorName: 'Dr. Prakash Rao',
      quantity: 2,
      reversal: false,
    },
  ],
  pending: [],
  discounts: [],
  charges: [
    {
      id: 'c-1',
      kind: 'NURSING',
      source: 'DAILY',
      date: '2026-11-23',
      description: '',
      quantity: 1,
      unitPricePaise: 180_000,
      amountPaise: 180_000,
      reversed: null,
    },
    {
      id: 'c-2',
      kind: 'CONSULTANT_VISIT',
      source: 'TALLY',
      date: '2026-11-23',
      description: 'Dr. Prakash Rao',
      quantity: 2,
      unitPricePaise: 30_000,
      amountPaise: 60_000,
      reversed: null,
    },
    {
      id: 'c-3',
      kind: 'PROCEDURE',
      source: 'TALLY',
      date: '2026-11-23',
      description: 'ECG',
      quantity: 1,
      unitPricePaise: 20_000,
      amountPaise: 20_000,
      reversed: null,
    },
  ],
};

function Money() {
  const state = useAccount({
    admissionId: 'adm-1',
    initial: account,
    initialErrorCode: null,
    changed: 'one',
  });
  return <MoneyCharges admissionId="adm-1" state={state} canWrite={false} canApprove />;
}

describe('tally charges on the account', () => {
  it('lists visits of one day by their fee, without dividing money', () => {
    const second = {
      id: 'c-4',
      kind: 'CONSULTANT_VISIT',
      source: 'TALLY' as const,
      date: '2026-11-23',
      description: 'Dr. Meena Iyer',
      quantity: 1,
      unitPricePaise: 50_000,
      amountPaise: 50_000,
      reversed: null,
    };
    function TwoFees() {
      const state = useAccount({
        admissionId: 'adm-1',
        initial: { ...account, charges: [...account.charges, second] },
        initialErrorCode: null,
        changed: 'one',
      });
      return <MoneyCharges admissionId="adm-1" state={state} canWrite={false} canApprove={false} />;
    }
    render(<TwoFees />);
    const days = screen.getByRole('table', { name: staffCopy.ipd.money.daily });
    expect(
      within(days).getByText(`2 × ${formatPaise(30_000)} + 1 × ${formatPaise(50_000)}`),
    ).toBeTruthy();
  });

  it('puts visits beside the daily charges, procedures with other charges, and unsigned apart', () => {
    render(<Money />);
    const days = screen.getByRole('table', { name: staffCopy.ipd.money.daily });
    expect(within(days).getByText(`2 × ${formatPaise(30_000)}`)).toBeTruthy();
    const other = screen.getByRole('table', { name: staffCopy.ipd.money.other });
    expect(other.textContent).toContain('Procedure: ECG');
    expect(other.textContent).not.toContain('Dr. Prakash Rao');
    // a tally charge is taken back from the tally, never here
    expect(within(other).queryByRole('button', { name: staffCopy.ipd.money.reverse })).toBeNull();
    const waiting = screen.getByRole('region', { name: staffCopy.ipd.money.unsignedTitle });
    expect(waiting.textContent).toContain('Procedure: ECG × 2');
  });
});

describe('visit fees in IPD setup', () => {
  const setup: IpdSetup = {
    today: '2026-11-24',
    categories: [],
    wards: [],
    settings: {
      nursingChargePaise: 0,
      dutyDoctorChargePaise: 0,
      depositIpdPaise: 0,
      depositSurgeryPaise: 0,
      billAlertPaise: 0,
    },
    visitFees: [
      {
        doctorId: 'doc-12345',
        name: 'Dr. Prakash Rao',
        department: 'Medicine',
        feePaise: null,
        next: null,
      },
    ],
  };

  it("changes a doctor's fee from a date", async () => {
    setupLoad.mockResolvedValue({ ok: true, data: setup });
    render(<IpdSetupScreen initial={setup} initialErrorCode={null} numberSeriesHref={null} />);
    const fees = screen.getByRole('table', { name: staffCopy.ipd.setup.visitFees.title });
    expect(within(fees).getByText(staffCopy.ipd.setup.visitFees.notSet)).toBeTruthy();
    fireEvent.click(within(fees).getByRole('button'));
    fireEvent.change(screen.getByLabelText(staffCopy.ipd.setup.visitFees.amount), {
      target: { value: '300' },
    });
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: staffCopy.ipd.setup.save }),
    );
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('PUT', 'visit-fees/doc-12345', {
        feePaise: 30_000,
        effectiveFrom: '2026-11-24',
      }),
    );
  });
});
