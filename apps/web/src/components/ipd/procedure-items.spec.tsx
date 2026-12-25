import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IpdSetupScreen } from '@/components/ipd/ipd-setup';
import { ProcedureItems } from '@/components/ipd/procedure-items';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { banner, lineOf } from '@/test/form-errors';
import type { IpdSetup, MovableTest, ProcedureList } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

const get = jest.fn();
const send = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  loadSetup: jest.fn(),
  ipdGet: (...a: unknown[]) => get(...a),
  ipdSend: (...a: unknown[]) => send(...a),
}));

const copy = staffCopy.ipd.setup.procedures;
const setupCopy = staffCopy.ipd.setup;

const list: ProcedureList = {
  today: '2026-11-24',
  canEdit: true,
  items: [
    {
      id: 'item-dress',
      code: 'DRS',
      name: 'Dressing',
      active: true,
      used: false,
      pricePaise: 25_000,
      next: { pricePaise: 30_000, effectiveFrom: '2026-11-30T18:30:00.000Z' },
    },
    {
      id: 'item-neb',
      code: 'NEB',
      name: 'Nebulisation',
      active: false,
      used: true,
      pricePaise: null,
      next: null,
    },
  ],
};

const test = (extra: Partial<MovableTest> = {}): MovableTest => ({
  id: 'item-inj',
  code: 'INJ',
  name: 'Injection',
  active: true,
  pricePaise: 5_000,
  waitingOrders: 0,
  ...extra,
});

let movable: MovableTest[] = [test()];

beforeEach(() => {
  movable = [test()];
  get.mockReset().mockImplementation((path: string) =>
    Promise.resolve(
      path.startsWith('procedure-items/movable')
        ? { ok: true, data: { items: movable } }
        : path.endsWith('/prices')
          ? {
              ok: true,
              data: {
                items: [
                  {
                    id: 'p-1',
                    amountPaise: 25_000,
                    effectiveFrom: '2026-11-01T04:00:00.000Z',
                    createdByName: 'Asha Rao',
                  },
                ],
              },
            }
          : { ok: true, data: list },
    ),
  );
  send.mockReset().mockResolvedValue({ ok: true, data: { id: 'x' } });
});

const show = (value: ProcedureList = list) => render(<ProcedureItems initial={value} />);
const click = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
const type = (label: string, value: string) =>
  fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(label), {
    target: { value },
  });
const save = () =>
  act(async () => {
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: setupCopy.save }),
    );
  });

describe('procedures in IPD setup', () => {
  it('lists each item with its price and the next one; a used item keeps its name', () => {
    show();
    const table = screen.getByRole('table', { name: copy.title });
    // on a phone every row becomes a card
    expect(table.className).toContain('data-table-stack');
    expect(table.textContent).toContain(formatPaise(25_000));
    expect(table.textContent).toContain(
      fill(copy.next, { price: formatPaise(30_000), date: '01 Dec 2026' }),
    );
    expect(table.textContent).toContain(copy.noPrice);
    expect(within(table).getByText(setupCopy.inactive)).toBeTruthy();
    expect(screen.getByRole('button', { name: `Dressing: ${copy.rename}` })).toBeTruthy();
    expect(screen.queryByRole('button', { name: `Nebulisation: ${copy.rename}` })).toBeNull();
    // nothing is ever deleted
    expect(screen.queryByRole('button', { name: new RegExp(setupCopy.remove) })).toBeNull();
  });

  it('offers no change to who does not set up every branch, only the prices', async () => {
    show({ ...list, canEdit: false });
    expect(screen.getByText(copy.everyBranch)).toBeTruthy();
    for (const name of [copy.add, copy.move, `Dressing: ${copy.rename}`]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByRole('button', { name: `Dressing: ${setupCopy.off}` })).toBeNull();
    await click(`Dressing: ${copy.price}`);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(fill(copy.historyBy, { name: 'Asha Rao' }));
    expect(within(dialog).queryByLabelText(copy.newPrice)).toBeNull();
  });

  it('adds one with its code, price in paise and start date, and marks a code in use', async () => {
    send.mockResolvedValueOnce({
      ok: false,
      status: 409,
      code: 'IPD_CONFLICT',
      reason: 'CODE_USED',
    });
    show();
    await click(copy.add);
    await save();
    expect(send).not.toHaveBeenCalled();
    expect(banner(screen.getByRole('dialog'))).toBe(staffCopy.ipd.errors.reasons.REQUIRED);
    type(copy.code, ' INJ ');
    type(copy.name, 'Injection');
    type(copy.amount, '50');
    await save();
    expect(send).toHaveBeenCalledWith('POST', 'procedure-items', {
      code: 'INJ',
      name: 'Injection',
      pricePaise: 5_000,
      effectiveFrom: '2026-11-24',
    });
    const code = within(screen.getByRole('dialog')).getByLabelText(copy.code);
    expect(lineOf(code as HTMLInputElement)).toBe(staffCopy.ipd.errors.conflicts.CODE_USED);
    await save();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText(setupCopy.saved)).toBeTruthy();
  });

  it('refuses a price of nothing, sets a new one from a date, renames and switches off', async () => {
    show();
    await click(`Dressing: ${copy.price}`);
    type(copy.newPrice, '0');
    await save();
    expect(send).not.toHaveBeenCalled();
    type(copy.newPrice, '350.50');
    await save();
    expect(send).toHaveBeenLastCalledWith('POST', 'procedure-items/item-dress/prices', {
      pricePaise: 35_050,
      effectiveFrom: '2026-11-24',
    });
    await click(`Dressing: ${copy.rename}`);
    type(copy.name, 'Large dressing');
    await save();
    expect(send).toHaveBeenLastCalledWith('PUT', 'procedure-items/item-dress', {
      name: 'Large dressing',
    });
    await click(`Dressing: ${setupCopy.off}`);
    expect(send).toHaveBeenLastCalledWith('PUT', 'procedure-items/item-dress', { active: false });
    await click(`Nebulisation: ${setupCopy.on}`);
    expect(send).toHaveBeenLastCalledWith('PUT', 'procedure-items/item-neb', { active: true });
  });

  async function chooseTest() {
    await click(copy.move);
    const box = screen.getByRole('combobox', { name: copy.labTest });
    fireEvent.click(box);
    fireEvent.click(await screen.findByRole('option', { name: /Injection/ }));
    await click(copy.continue);
  }

  it('moves a lab test only after a window that names it and says it cannot be undone', async () => {
    show();
    await click(copy.move);
    await click(copy.continue);
    expect(banner(screen.getByRole('dialog'))).toBe(copy.needTest);
    await click(setupCopy.cancel);
    await chooseTest();
    const dialog = screen.getByRole('dialog', {
      name: fill(copy.confirmTitle, { name: 'Injection' }),
    });
    expect(dialog.textContent).toContain(
      fill(copy.confirmText, { name: 'Injection', code: 'INJ' }),
    );
    expect(dialog.textContent).toContain(copy.cannotUndo);
    expect(send).not.toHaveBeenCalled();
    await click(copy.confirm);
    expect(send).toHaveBeenCalledWith('POST', 'procedure-items/item-inj/move', {});
    expect(screen.getByText(fill(copy.moved, { name: 'Injection' }))).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says how many orders are waiting and does not move while they are', async () => {
    movable = [test({ waitingOrders: 3 })];
    show();
    await chooseTest();
    expect(screen.getByRole('dialog').textContent).toContain(fill(copy.waitingMany, { n: '3' }));
    expect((screen.getByRole('button', { name: copy.confirm }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('reads the list itself when the server could not, and says why it failed', async () => {
    get.mockResolvedValueOnce({ ok: false, status: 503, code: 'UNAVAILABLE' });
    render(<ProcedureItems initial={null} />);
    expect(await screen.findByText(staffCopy.errors.unreachable)).toBeTruthy();
    await click(setupCopy.retry);
    expect(screen.getByRole('table', { name: copy.title })).toBeTruthy();
  });

  it('is a block of the IPD setup screen', () => {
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
      visitFees: [],
    };
    render(
      <IpdSetupScreen
        initial={setup}
        initialErrorCode={null}
        numberSeriesHref={null}
        procedures={list}
      />,
    );
    expect(screen.getByRole('region', { name: copy.title })).toBeTruthy();
  });
});
