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

/** Each address has its own answer; `tally` is what the tally of the admission says. */
function serve(tally: unknown) {
  get.mockImplementation((path: string) =>
    Promise.resolve(
      path === 'doctors'
        ? {
            ok: true,
            data: { items: [{ id: 'doc-1', name: 'Dr. Prakash Rao', department: null }] },
          }
        : path === 'procedures'
          ? {
              ok: true,
              data: {
                items: [
                  { id: 'item-ecg', name: 'ECG', group: 'LAB', pricePaise: 20_000 },
                  { id: 'item-inj', name: 'Dressing', group: 'PROCEDURE', pricePaise: 5_000 },
                  { id: 'item-xray', name: 'X-ray chest', group: 'SCAN', pricePaise: 40_000 },
                ],
              },
            }
          : { ok: true, data: tally },
    ),
  );
}

beforeEach(() => {
  get.mockReset();
  serve(view);
  send.mockReset().mockResolvedValue({ ok: true, data: { id: 'x' } });
});

const combo = (label: string) => screen.getByRole('combobox', { name: label }) as HTMLInputElement;

/** Type into a search list and tap the row. */
function pick(label: string, typed: string, row: RegExp) {
  fireEvent.click(combo(label));
  fireEvent.change(combo(label), { target: { value: typed } });
  fireEvent.click(screen.getByRole('option', { name: row }));
}

/** The lists load after the first paint. */
const listsRead = () =>
  waitFor(() => {
    expect(get.mock.calls.map((c) => c[0])).toEqual(
      expect.arrayContaining(['doctors', 'procedures']),
    );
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
  it('shows one row for each entry under its day, with the bed move, status and totals', async () => {
    await showTally();
    const table = screen.getByRole('table', { name: copy.record });
    const days = [...table.querySelectorAll('tbody')];
    // newest day first; each day's heading says the date, any bed move and the day total
    expect(
      days.map((d) => d.querySelector('.tally-day-name')!.firstElementChild!.textContent),
    ).toEqual(['23 Nov', '22 Nov']);
    expect(days[1]!.textContent).toContain(fill(copy.admittedTo, { bed: 'General, G1' }));
    expect(days[0]!.querySelector('.tally-day-total')!.textContent).toBe(
      `${copy.dayTotal}${formatPaise(50_000)}`,
    );
    const rows = [...days[0]!.querySelectorAll('.tally-row')];
    expect(rows.map((r) => r.querySelector('.tally-what')!.textContent)).toEqual([
      fill(copy.visitOne, { n: '1' }),
      'ECG',
    ]);
    expect(rows[0]!.textContent).toContain('Dr. Prakash Rao');
    expect(rows[1]!.querySelector('.tally-amount')!.textContent).toBe(formatPaise(20_000));
    expect(within(table).getAllByText(copy.signed)).toHaveLength(1);
    expect(within(table).getAllByText(copy.waiting)).toHaveLength(2);
    const soFar = screen.getByRole('region', { name: copy.soFar });
    expect(soFar.textContent).toContain(`${copy.visitsSigned}${formatPaise(30_000)}`);
    expect(soFar.textContent).toContain(`${copy.waitingAmount}${formatPaise(50_000)}`);
  });

  it('shows no amount at all to someone the API sends none', async () => {
    serve({ ...view, entries: view.entries.map((e) => ({ ...e, amountPaise: undefined })) });
    await showTally();
    const table = screen.getByRole('table', { name: copy.record });
    expect(within(table).queryByText(copy.colAmount)).toBeNull();
    expect(table.textContent).not.toContain('₹');
    expect(table.textContent).not.toContain(copy.dayTotal);
  });

  it('hides taken-back entries until asked, then strikes them through with the reason', async () => {
    serve({
      ...view,
      entries: [
        entry('t-1', { reversedById: 't-9', canSign: false }),
        entry('t-2', { kind: 'PROCEDURE', itemName: 'ECG', amountPaise: 20_000 }),
        entry('t-9', { reversesId: 't-1', reason: 'Written twice', amountPaise: undefined }),
      ],
    });
    await showTally(true, false);
    const table = screen.getByRole('table', { name: copy.record });
    expect(table.textContent).not.toContain('Written twice');
    expect(table.querySelector('.tally-day-total')!.textContent).toContain(formatPaise(20_000));
    const show = screen.getByRole('button', { name: fill(copy.showTakenBack, { n: '1' }) });
    fireEvent.click(show);
    expect(table.querySelector('s')!.textContent).toBe(fill(copy.visitOne, { n: '1' }));
    expect(table.textContent).toContain(fill(copy.takenBack, { reason: 'Written twice' }));
    expect(within(table).getByText(copy.statusTakenBack)).toBeTruthy();
    // still not counted
    expect(table.querySelector('.tally-day-total')!.textContent).not.toContain(formatPaise(50_000));
    fireEvent.click(screen.getByRole('button', { name: copy.hideTakenBack }));
    expect(table.textContent).not.toContain('Written twice');
  });

  it('groups the items to pick under Visits, Procedures, Scans and Lab tests, and narrows them', async () => {
    await showTally();
    await listsRead();
    fireEvent.click(combo(copy.what));
    const list = screen.getByRole('listbox', { name: copy.what });
    const groups = () =>
      within(list)
        .getAllByRole('group')
        .map((g) => g.textContent);
    await waitFor(() =>
      expect(groups()).toEqual([
        `${copy.groupVisits}${copy.visit}`,
        `${copy.groupProcedures}Dressing · ${formatPaise(5_000)}`,
        `${copy.groupScans}X-ray chest · ${formatPaise(40_000)}`,
        `${copy.groupLab}ECG · ${formatPaise(20_000)}`,
      ]),
    );
    fireEvent.change(combo(copy.what), { target: { value: 'chest x' } });
    expect(groups()).toEqual([`${copy.groupScans}X-ray chest · ${formatPaise(40_000)}`]);
    fireEvent.change(combo(copy.what), { target: { value: 'zzz' } });
    expect(within(list).queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText(staffCopy.searchSelect.noMatch)).toBeTruthy();
  });

  it('leaves out a heading with nothing under it', async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve(
        path === 'procedures'
          ? {
              ok: true,
              data: { items: [{ id: 'item-inj', name: 'Dressing', group: 'PROCEDURE' }] },
            }
          : path === 'doctors'
            ? { ok: true, data: { items: [] } }
            : { ok: true, data: view },
      ),
    );
    await showTally();
    await listsRead();
    fireEvent.click(combo(copy.what));
    await waitFor(() => expect(screen.getByText(copy.groupProcedures)).toBeTruthy());
    expect(screen.queryByText(copy.groupScans)).toBeNull();
    expect(screen.queryByText(copy.groupLab)).toBeNull();
  });

  it('says that an earlier day is charged at the price of that date', async () => {
    await showTally();
    await listsRead();
    pick(copy.what, 'dress', /Dressing/);
    // today: the price in the list is the price charged
    expect(screen.queryByText(copy.priceOfDate)).toBeNull();
    const day = screen.getByRole('textbox', { name: copy.date });
    fireEvent.change(day, { target: { value: '23/11/2026' } });
    fireEvent.blur(day);
    expect(screen.getByText(copy.priceOfDate)).toBeTruthy();
  });

  it('writes a procedure with one key and reads the tally again', async () => {
    const onChanged = await showTally();
    await listsRead();
    // typed but not picked: nothing is chosen, so nothing can be saved by mistake
    fireEvent.click(combo(copy.what));
    fireEvent.change(combo(copy.what), { target: { value: 'ec' } });
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    expect(lineOf(combo(copy.what))).toBe(staffCopy.ipd.fieldErrors.what);
    expect(send).not.toHaveBeenCalled();
    // the arrow keys and Enter pick, and Enter does not send the form while the list is up
    fireEvent.keyDown(combo(copy.what), { key: 'Enter' });
    expect(combo(copy.what).value).toBe(`ECG · ${formatPaise(20_000)}`);
    expect(send).not.toHaveBeenCalled();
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
    await listsRead();
    const press = () =>
      act(async () => {
        fireEvent.click(screen.getByRole('button', { name: copy.add }));
      });
    const reads = () => get.mock.calls.filter((c) => c[0] === 'admissions/adm-1/tally').length;
    const before = reads();
    await press();
    // read again: the entry may be there
    expect(reads()).toBe(before + 1);
    pick(copy.what, 'ecg', /ECG/);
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
    serve({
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

  const rowOf = (index: number) =>
    screen.getByRole('table', { name: copy.record }).querySelectorAll('.tally-row')[
      index
    ] as HTMLElement;
  const buttons = (row: HTMLElement) =>
    within(row)
      .queryAllByRole('button')
      .map((b) => b.textContent);

  it('asks the doctor about a signed entry, in a window of its own', async () => {
    await showTally(true, false);
    // signed: ask its doctor; unsigned: remove
    expect(buttons(rowOf(2))).toEqual([copy.askBack]);
    expect(buttons(rowOf(0))).toEqual([copy.remove]);
    fireEvent.click(within(rowOf(2)).getByRole('button'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: copy.askTitle })).toBeTruthy();
    expect(dialog.textContent).toContain('It leaves the bill after the doctor signs.');
    fireEvent.change(within(dialog).getByLabelText(copy.reason), { target: { value: 'Twice' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: copy.askBack }));
    });
    expect(send.mock.calls[0]![1]).toBe('tally/t-1/reverse');
  });

  it('offers only "take off bill" to whoever may do it directly', async () => {
    serve({ ...view, entries: [charged({ canTakeBack: true }), entry('t-2')] });
    await showTally(true, false);
    expect(buttons(rowOf(0))).toEqual([copy.takeOff]);
    expect(buttons(rowOf(1))).toEqual([copy.remove]);
  });

  it('turns into the direct window when the entry was signed meanwhile and may be taken off', async () => {
    await showTally(true, false);
    serve({
      ...view,
      entries: view.entries.map((e) =>
        e.id === 't-2'
          ? {
              ...e,
              canTakeBack: true,
              signed: { by: 'Dr. Prakash Rao', at: '2026-11-23T12:00:00.000Z' },
            }
          : e,
      ),
    });
    await act(async () => {
      fireEvent.click(within(rowOf(0)).getByRole('button'));
    });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: copy.offBillTitle })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(copy.reason), { target: { value: 'Twice' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: copy.takeOff }));
    });
    expect(send.mock.calls[0]![1]).toBe('tally/t-2/take-back');
  });

  it('tells the truth when the doctor signed while the tab was open', async () => {
    await showTally(true, false);
    serve({
      ...view,
      entries: view.entries.map((e) =>
        e.id === 't-2'
          ? { ...e, signed: { by: 'Dr. Prakash Rao', at: '2026-11-23T12:00:00.000Z' } }
          : e,
      ),
    });
    await act(async () => {
      fireEvent.click(within(rowOf(0)).getByRole('button', { name: /^Remove/ }));
    });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: copy.askTitle })).toBeTruthy();
    expect(dialog.textContent).not.toContain('never charged');
  });

  it('lets an Admin take a charged entry off without the doctor, only with a reason', async () => {
    serve({ ...view, entries: [charged({ canTakeBack: true }), entry('t-2')] });
    const onChanged = await showTally(false, false);
    // only the charged entry is offered
    const offered = screen.getAllByRole('button', { name: /off the bill/ });
    expect(offered).toHaveLength(1);
    fireEvent.click(offered[0]!);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(copy.offBillTitle);
    expect(dialog.textContent).toContain(
      fill(copy.takeOffLine, {
        what: fill(copy.priced, {
          name: fill(copy.visitOne, { n: '1' }),
          price: formatPaise(30_000),
        }),
        date: '23 Nov',
      }),
    );
    const submit = () => within(dialog).getByRole('button', { name: copy.takeOff });
    fireEvent.click(submit());
    expect(banner(dialog)).toBeNull();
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
    serve({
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
    });
    await showTally(true, false);
    const table = screen.getByRole('table', { name: copy.record });
    fireEvent.click(screen.getByRole('button', { name: fill(copy.showTakenBack, { n: '1' }) }));
    expect(table.textContent).toContain(
      fill(copy.takenOff, { name: 'Anita Menon', reason: 'Doctor has left' }),
    );
    expect(screen.queryByRole('button', { name: /off the bill|take back|^Remove/i })).toBeNull();
  });

  it('takes an entry back only with a reason, and offers no signing without the right', async () => {
    await showTally(true, false);
    expect(screen.queryByRole('button', { name: copy.signAll })).toBeNull();
    // an entry that is not signed yet is only removed
    fireEvent.click(within(rowOf(0)).getByRole('button', { name: /^Remove/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: copy.removeTitle })).toBeTruthy();
    expect(dialog.textContent).toContain('Not signed, so it was never charged.');
    const submit = () => within(dialog).getByRole('button', { name: copy.remove });
    fireEvent.click(submit());
    expect(banner(dialog)).toBeNull();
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
    serve({ doctor: true, days: [] });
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
