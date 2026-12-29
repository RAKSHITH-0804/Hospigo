import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BedBoardScreen } from '@/components/ipd/bed-board';
import { IpdSetupScreen } from '@/components/ipd/ipd-setup';
import { staffCopy } from '@/config/staff-copy';
import { banner, lineOf } from '@/test/form-errors';
import { fill } from '@/lib/opd/clinical-format';
import type { BedBoard, IpdSetup } from '@/lib/ipd/types';

const get = jest.fn();
const send = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  loadSetup: () => get('setup'),
  loadBoard: () => get('board'),
  ipdSend: (...a: unknown[]) => send(...a),
}));

const copy = staffCopy.ipd.setup;

const board: BedBoard = {
  categories: [
    { id: 'c-gen', name: 'General' },
    { id: 'c-pri', name: 'Private' },
  ],
  wards: [
    {
      id: 'w-one',
      name: 'First floor',
      categoryId: 'c-gen',
      categoryName: 'General',
      gender: 'MALE_ONLY',
      beds: [
        { id: 'b-1', bedNo: 1, status: 'AVAILABLE', occupant: null },
        { id: 'b-2', bedNo: 2, status: 'AVAILABLE', occupant: null },
      ],
    },
    {
      id: 'w-two',
      name: 'P1',
      categoryId: 'c-pri',
      categoryName: 'Private',
      gender: 'ANYONE',
      beds: [{ id: 'b-3', bedNo: 1, status: 'AVAILABLE', occupant: null }],
    },
  ],
  waiting: [],
};

const setup: IpdSetup = {
  today: '2026-11-24',
  categories: [
    {
      id: 'c-gen',
      name: 'General',
      active: true,
      ratePaise: 100000,
      next: null,
      rates: [{ ratePaise: 100000, effectiveFrom: '2026-11-01' }],
      wardCount: 1,
    },
  ],
  wards: [
    {
      id: 'w-one',
      name: 'First floor',
      categoryId: 'c-gen',
      gender: 'ANYONE',
      active: true,
      beds: [
        { id: 'b-1', bedNo: 1, active: true },
        { id: 'b-2', bedNo: 2, active: true },
      ],
    },
  ],
  settings: {
    nursingChargePaise: 50000,
    dutyDoctorChargePaise: 0,
    depositIpdPaise: 500000,
    depositSurgeryPaise: 2000000,
    billAlertPaise: 0,
  },
  visitFees: [],
};

beforeEach(() => {
  get.mockReset();
  send.mockReset();
  get.mockResolvedValue({ ok: true, data: setup });
  send.mockResolvedValue({ ok: true, data: { id: 'x' } });
});

describe('Bed board', () => {
  it('shows each ward with its beds and filters by room category', () => {
    render(<BedBoardScreen initial={board} initialErrorCode={null} canSetup={false} />);
    expect(screen.getByRole('region', { name: 'First floor' })).toBeTruthy();
    // a single room sits in the card of its category, under its own name
    expect(within(screen.getByRole('region', { name: 'Private' })).getByText('P1')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(staffCopy.ipd.board.filterLabel), {
      target: { value: 'c-pri' },
    });
    expect(screen.queryByRole('region', { name: 'First floor' })).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Private' })).getByText('P1')).toBeTruthy();
  });

  it('shows everything again when the chosen category is gone after a refresh', async () => {
    get.mockResolvedValue({
      ok: true,
      data: { categories: [board.categories[0]], wards: [board.wards[0]], waiting: [] },
    });
    render(<BedBoardScreen initial={board} initialErrorCode={null} canSetup={false} />);
    fireEvent.change(screen.getByLabelText(staffCopy.ipd.board.filterLabel), {
      target: { value: 'c-pri' },
    });
    fireEvent.click(screen.getByRole('button', { name: staffCopy.ipd.board.refresh }));
    expect(await screen.findByRole('region', { name: 'First floor' })).toBeTruthy();
  });

  it('counts the beds and finds one by name, patient or IP number', () => {
    const busy: BedBoard = {
      ...board,
      wards: [
        {
          ...board.wards[0]!,
          beds: [
            {
              id: 'b-1',
              bedNo: 1,
              status: 'OCCUPIED',
              occupant: {
                admissionId: 'a1',
                ipNumber: '2026/0001',
                name: 'Suresh Patil',
                admittedAt: '2026-11-22T06:00:00.000Z',
              },
            },
            { id: 'b-2', bedNo: 2, status: 'CLEANING', occupant: null },
          ],
        },
        board.wards[1]!,
      ],
    };
    render(<BedBoardScreen initial={busy} initialErrorCode={null} canSetup={false} />);
    const ward = screen.getByRole('region', { name: 'First floor' });
    expect(within(ward).getByText('1 of 2 in use')).toBeTruthy();
    const search = screen.getByLabelText(staffCopy.ipd.board.search);
    fireEvent.change(search, { target: { value: '2026/0001' } });
    expect(screen.getByText('Suresh Patil')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Private' })).toBeNull();
    fireEvent.change(search, { target: { value: 'nobody' } });
    expect(screen.getByText(staffCopy.ipd.board.noMatch)).toBeTruthy();
  });

  it('with no beds, offers the setup only to someone who may open it', () => {
    const none = { categories: [], wards: [], waiting: [] };
    const { rerender } = render(
      <BedBoardScreen initial={none} initialErrorCode={null} canSetup={false} />,
    );
    expect(screen.queryByRole('link', { name: staffCopy.ipd.board.openSetup })).toBeNull();
    rerender(<BedBoardScreen initial={none} initialErrorCode={null} canSetup />);
    expect(screen.getByRole('link', { name: staffCopy.ipd.board.openSetup })).toBeTruthy();
  });
});

describe('IPD setup', () => {
  const show = (numberSeriesHref: string | null = null) =>
    render(
      <IpdSetupScreen
        initial={setup}
        initialErrorCode={null}
        numberSeriesHref={numberSeriesHref}
      />,
    );

  it('links to the number series only for a person who may open it', () => {
    show();
    expect(screen.queryByRole('link', { name: copy.ipNumberLink })).toBeNull();
  });

  it('after a failed load, trying again shows the stored amounts, never zeros', async () => {
    render(
      <IpdSetupScreen initial={null} initialErrorCode="UNAVAILABLE" numberSeriesHref={null} />,
    );
    fireEvent.click(screen.getByRole('button', { name: copy.retry }));
    const nursing = (await screen.findByLabelText(copy.amounts.nursing)) as HTMLInputElement;
    expect(nursing.value).toBe('500.00');
  });

  it('adds a room category with its rate in paise', async () => {
    show('/app/settings/bill-numbers');
    fireEvent.click(screen.getByRole('button', { name: copy.categories.add }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(copy.categories.name), {
      target: { value: 'Deluxe' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.categories.rate), {
      target: { value: '2500.50' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('POST', 'categories', {
        name: 'Deluxe',
        ratePaise: 250050,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('adds many rooms at once and shows what will be made; a refusal stays in the card', async () => {
    send.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'IPD_CONFLICT',
      reason: 'NAME_USED',
    });
    show();
    const dialog = screen.getByRole('region', { name: copy.wards.addMany });
    const type = (label: string, value: string) =>
      fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
    type(copy.wards.prefix, 'P');
    type(copy.wards.from, '1');
    type(copy.wards.to, '15');
    expect(within(dialog).getByRole('status').textContent).toBe('Will create P1 to P15');
    fireEvent.click(
      within(dialog).getByRole('button', { name: fill(copy.wards.createMany, { n: '15' }) }),
    );
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      staffCopy.ipd.errors.conflicts.NAME_USED,
    );
    expect(send).toHaveBeenCalledWith('POST', 'wards/bulk', {
      prefix: 'P',
      from: 1,
      to: 15,
      categoryId: 'c-gen',
      gender: 'ANYONE',
      beds: 1,
    });
  });

  it('marks every empty box of the many-rooms form, and calls words in a number box what they are', () => {
    show();
    const card = screen.getByRole('region', { name: copy.wards.addMany });
    const box = (label: string) => within(card).getByLabelText(label);
    const create = () =>
      fireEvent.click(within(card).getByRole('button', { name: copy.wards.create }));
    const lines = staffCopy.ipd.fieldErrors;
    create();
    expect(banner(card)).toBe(staffCopy.ipd.errors.reasons.REQUIRED);
    expect(lineOf(box(copy.wards.prefix))).toBe(lines.prefix);
    expect(lineOf(box(copy.wards.from))).toBe(lines.firstNumber);
    expect(lineOf(box(copy.wards.to))).toBe(lines.lastNumber);
    expect(document.activeElement).toBe(box(copy.wards.prefix));
    fireEvent.change(box(copy.wards.prefix), { target: { value: 'P' } });
    fireEvent.change(box(copy.wards.from), { target: { value: 'one' } });
    fireEvent.change(box(copy.wards.to), { target: { value: '3' } });
    create();
    expect(banner(card)).toBe(staffCopy.ipd.errors.reasons.NOT_A_WHOLE_NUMBER);
    expect(lineOf(box(copy.wards.from))).toBe(lines.wholeNumber);
    expect(lineOf(box(copy.wards.to))).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('a refusal about one box of a window marks that box, and it is gone when the window is opened again', async () => {
    send.mockResolvedValue({ ok: false, status: 409, code: 'IPD_CONFLICT', reason: 'NAME_USED' });
    show();
    const openAdd = () => {
      fireEvent.click(screen.getByRole('button', { name: copy.categories.add }));
      return screen.getByRole('dialog');
    };
    let dialog = openAdd();
    fireEvent.change(within(dialog).getByLabelText(copy.categories.name), {
      target: { value: 'General' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.categories.rate), {
      target: { value: '900' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
    });
    const name = within(dialog).getByLabelText(copy.categories.name);
    // a clash says more than "already used": its box takes the whole sentence, once
    expect(lineOf(name)).toBe(staffCopy.ipd.errors.conflicts.NAME_USED);
    expect(banner(dialog)).toBeNull();
    expect(document.activeElement).toBe(name);
    fireEvent.click(within(dialog).getByRole('button', { name: copy.cancel }));
    dialog = openAdd();
    expect(lineOf(within(dialog).getByLabelText(copy.categories.name))).toBeNull();
  });

  it('saves the amounts in paise and refuses text that is not an amount', async () => {
    show();
    const nursing = screen.getByLabelText(copy.amounts.nursing);
    fireEvent.change(nursing, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    expect(banner()).toBe(copy.amounts.invalid);
    // the box is in the other card: it is marked and takes the focus
    expect(lineOf(nursing)).toBe(staffCopy.ipd.fieldErrors.amountInvalid);
    expect(document.activeElement).toBe(nursing);
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(nursing, { target: { value: '750' } });
    expect(lineOf(nursing)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('PUT', 'settings', {
        nursingChargePaise: 75000,
        dutyDoctorChargePaise: 0,
        depositIpdPaise: 500000,
        depositSurgeryPaise: 2000000,
        billAlertPaise: 0,
      }),
    );
  });
});
