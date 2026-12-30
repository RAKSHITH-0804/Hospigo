import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MoneyCharges, useAccount } from '@/components/ipd/money-section';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { banner, lineOf } from '@/test/form-errors';
import type { AccountCharge, AccountView } from '@/lib/ipd/types';

/** A required field's label ends with the mark. */
const req = (label: string) => `${label} ${staffCopy.field.requiredMark}`;

const get = jest.fn();
const send = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  loadRooms: () => Promise.resolve({ ok: false, status: 500, code: 'x' }),
  ipdGet: (...a: unknown[]) => get(...a),
  ipdSend: (...a: unknown[]) => send(...a),
}));

const copy = staffCopy.ipd.money;

const line = (id: string, extra: Partial<AccountCharge>): AccountCharge => ({
  id,
  kind: 'NURSING',
  source: 'DAILY',
  date: '2026-11-22',
  description: '',
  quantity: 1,
  unitPricePaise: 50_000,
  amountPaise: 50_000,
  reversed: null,
  ...extra,
});

const account: AccountView = {
  open: true,
  admittedOn: '2026-11-22',
  today: '2026-11-24',
  postedPaise: 175_100,
  pendingPaise: 50_000,
  chargesPaise: 225_100,
  discountPaise: 10_000,
  balancePaise: 215_100,
  discountAboveCharges: false,
  billAlertPaise: 0,
  billAlert: false,
  depositPaise: 0,
  refundedPaise: 0,
  depositHeldPaise: 0,
  toPayPaise: 215_100,
  deposits: [],
  refundablePaise: 0,
  refunds: [],
  refundRequests: [],
  unsigned: [],
  pending: [{ date: '2026-11-23', kind: 'NURSING', amountPaise: 50_000 }],
  charges: [
    line('c-room', {
      kind: 'ROOM_RENT',
      description: 'General',
      unitPricePaise: 100_000,
      amountPaise: 100_000,
    }),
    line('c-nurse', {}),
    line('c-old', {
      amountPaise: 99_900,
      reversed: { at: '2026-11-23T04:00:00.000Z', by: 'Meera Nair', reason: null, bySystem: true },
    }),
    line('c-other', {
      kind: 'OTHER',
      source: 'MANUAL',
      description: 'Dressing',
      quantity: 2,
      unitPricePaise: 12_550,
      amountPaise: 25_100,
    }),
  ],
  discounts: [
    {
      id: 'd-1',
      amountPaise: 10_000,
      reason: 'Hardship',
      at: '2026-11-23T05:00:00.000Z',
      by: 'Meera Nair',
      reversed: null,
    },
  ],
};

type Props = {
  initial?: AccountView;
  canWrite?: boolean;
  canApprove?: boolean;
  changed?: string;
};

/** The Charges tab wired to its account, as the patient file wires it. */
function Harness({
  initial = account,
  canWrite = false,
  canApprove = false,
  changed = 'one',
}: Props) {
  const state = useAccount({ admissionId: 'adm-1', initial, initialErrorCode: null, changed });
  return (
    <MoneyCharges admissionId="adm-1" state={state} canWrite={canWrite} canApprove={canApprove} />
  );
}

const view = (props: Props = {}) => <Harness {...props} />;
const button = (name: string) => screen.queryByRole('button', { name });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  get.mockReset().mockResolvedValue({ ok: true, data: account });
  send.mockReset().mockResolvedValue({ ok: true, data: { id: 'x' } });
});

describe('the Money section of a patient file', () => {
  it('shows totals, one row for each day and no taken-back daily line; no buttons to a reader', () => {
    render(view());
    expect(screen.getByText(formatPaise(215_100))).toBeTruthy();
    const days = screen.getByRole('table', { name: copy.daily });
    expect(within(days).getByText(formatPaise(150_000))).toBeTruthy();
    expect(within(days).queryByText(formatPaise(99_900))).toBeNull();
    expect(
      within(screen.getByRole('table', { name: copy.other })).getByText('Dressing'),
    ).toBeTruthy();
    // the log keeps the taken-back line, saying who corrected it
    const log = screen.getByRole('table', { name: copy.log });
    expect(within(log).getByText(formatPaise(99_900))).toBeTruthy();
    for (const name of [copy.addDays, copy.addCharge, copy.giveDiscount, copy.reverse]) {
      expect(button(name)).toBeNull();
    }
  });

  it('lists room and fees without the days not yet added, so the bill rows add up', () => {
    render(view());
    const bill = screen.getByRole('region', { name: copy.billSoFar });
    // posted 1751.00 = 1500.00 room and fees + 251.00 other; then 500.00 not yet added, less 100.00
    for (const paise of [150_000, 25_100, 50_000, 10_000, 215_100]) {
      expect(within(bill).getByText(formatPaise(paise))).toBeTruthy();
    }
  });

  it('adds the daily charges and reads the account again', async () => {
    render(view({ canWrite: true }));
    await act(async () => {
      fireEvent.click(button(copy.addDays)!);
    });
    expect(send).toHaveBeenCalledWith('POST', 'admissions/adm-1/account/refresh');
    expect(get).toHaveBeenCalledWith('admissions/adm-1/account');
  });

  it('reads again when the patient file changed, not on a plain redraw', async () => {
    const { rerender } = render(view());
    rerender(view());
    expect(get).not.toHaveBeenCalled();
    await act(async () => {
      rerender(view({ changed: 'two' }));
    });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('sends a charge in whole paise with one key, after saying what is missing', async () => {
    render(view({ canWrite: true }));
    fireEvent.click(button(copy.addCharge)!);
    const dialog = screen.getByRole('dialog');
    const submit = () => within(dialog).getByRole('button', { name: copy.addCharge });
    fireEvent.click(submit());
    // said on the box, and not again at the top
    expect(banner(dialog)).toBeNull();
    expect(lineOf(within(dialog).getByLabelText(req(copy.description)))).toBe(
      staffCopy.ipd.fieldErrors.description,
    );
    type(req(copy.description), 'Oxygen');
    type(req(copy.price), '12.505');
    fireEvent.click(submit());
    expect(banner(dialog)).toBeNull();
    // a wrong amount says how to type it
    expect(lineOf(within(dialog).getByLabelText(req(copy.price)))).toBe(copy.needAmount);
    expect(send).not.toHaveBeenCalled();
    type(req(copy.price), '125.5');
    type(req(copy.quantity), '3');
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(send).toHaveBeenCalledWith('POST', 'admissions/adm-1/charges', {
      description: 'Oxygen',
      quantity: 3,
      unitPricePaise: 12_550,
      date: '2026-11-24',
      idempotencyKey: expect.any(String),
    });
  });

  it('gives a discount and reverses a charge only with a reason, for an approver', async () => {
    render(view({ canApprove: true }));
    fireEvent.click(button(copy.giveDiscount)!);
    type(req(copy.discountAmount), '50');
    type(req(copy.reason), 'Hardship');
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: copy.giveDiscount }),
      );
    });
    expect(send).toHaveBeenLastCalledWith('POST', 'admissions/adm-1/discounts', {
      amountPaise: 5_000,
      reason: 'Hardship',
      idempotencyKey: expect.any(String),
    });
    // the hand-entered charge and the discount can be reversed; daily lines cannot
    expect(screen.getAllByRole('button', { name: copy.reverse })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: copy.reverse })[0]!);
    const dialog = screen.getByRole('dialog');
    const submit = () => within(dialog).getByRole('button', { name: copy.reverse });
    fireEvent.click(submit());
    expect(banner(dialog)).toBeNull();
    expect(lineOf(within(dialog).getByLabelText(req(copy.reason)))).toBe(
      staffCopy.ipd.fieldErrors.reason,
    );
    type(req(copy.reason), 'Entered twice');
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(send).toHaveBeenLastCalledWith('POST', 'charges/c-other/reverse', {
      reason: 'Entered twice',
      idempotencyKey: expect.any(String),
    });
  });

  it('offers nothing on a closed account and warns when discounts pass the charges', () => {
    render(
      view({
        canWrite: true,
        canApprove: true,
        initial: { ...account, open: false, discountAboveCharges: true },
      }),
    );
    expect(screen.getByText(copy.discountAbove)).toBeTruthy();
    for (const name of [copy.addDays, copy.addCharge, copy.giveDiscount, copy.reverse]) {
      expect(button(name)).toBeNull();
    }
  });
});
