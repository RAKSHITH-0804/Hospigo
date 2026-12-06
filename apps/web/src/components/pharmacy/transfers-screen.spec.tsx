import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { TransfersScreen } from '@/components/pharmacy/transfers-screen';
import { staffCopy } from '@/config/staff-copy';
import type { TransferDetail, TransferLine, TransferSummary } from '@/lib/pharmacy/transfer-types';

const listMock = jest.fn();
const getMock = jest.fn();
const sendMock = jest.fn();
const receiveMock = jest.fn();
const destMock = jest.fn();
const noticesMock = jest.fn();
const readMock = jest.fn();
jest.mock('@/lib/pharmacy/transfer-client', () => ({
  listTransfers: (...a: unknown[]) => listMock(...a),
  getTransfer: (...a: unknown[]) => getMock(...a),
  sendTransfer: (...a: unknown[]) => sendMock(...a),
  receiveTransfer: (...a: unknown[]) => receiveMock(...a),
  listDestinations: (...a: unknown[]) => destMock(...a),
  listNotices: (...a: unknown[]) => noticesMock(...a),
  markNoticeRead: (...a: unknown[]) => readMock(...a),
}));
const listMedicinesMock = jest.fn();
jest.mock('@/lib/pharmacy/client', () => ({
  listMedicines: (...a: unknown[]) => listMedicinesMock(...a),
}));

const copy = staffCopy.pharmacy.transfers;
const MAIN = 'b-main';
const EAST = 'b-east';
const ok = (data: unknown) => ({ ok: true, data });

const summary = (over: Partial<TransferSummary> = {}): TransferSummary => ({
  id: 't1',
  status: 'IN_TRANSIT',
  fromBranch: { id: MAIN, name: 'Main' },
  toBranch: { id: EAST, name: 'East' },
  note: null,
  sentAt: '2026-12-05T06:30:00.000Z',
  receivedAt: null,
  lineCount: 2,
  unitsSent: 30,
  unitsReceived: null,
  difference: false,
  ...over,
});
const line = (over: Partial<TransferLine> = {}): TransferLine => ({
  id: 'l1',
  lineNo: 1,
  medicineId: 'm1',
  medicineCode: 'PCM',
  medicineName: 'Paracetamol',
  unit: 'TABLET',
  packUnit: 'STRIP',
  packsPerBox: 5,
  unitsPerPack: 10,
  batchNumber: 'LOT1',
  expiryDate: '2031-12-31',
  quantitySent: 20,
  sent: { boxes: 0, packs: 2, units: 0 },
  quantityReceived: null,
  received: null,
  shortBy: null,
  ...over,
});
const detail = (over: Partial<TransferDetail> = {}): TransferDetail => ({
  ...summary(),
  lines: [
    line(),
    line({
      id: 'l2',
      lineNo: 2,
      batchNumber: 'LOT2',
      quantitySent: 10,
      sent: { boxes: 0, packs: 1, units: 0 },
    }),
  ],
  ...over,
});

beforeEach(() => {
  [
    listMock,
    getMock,
    sendMock,
    receiveMock,
    destMock,
    noticesMock,
    readMock,
    listMedicinesMock,
  ].forEach((m) => m.mockReset());
  listMock.mockResolvedValue(ok({ page: 1, pageSize: 25, total: 1, items: [summary()] }));
  noticesMock.mockResolvedValue(ok({ page: 1, pageSize: 25, total: 0, unread: 0, items: [] }));
  destMock.mockResolvedValue(ok({ items: [{ id: EAST, name: 'East' }] }));
});

describe('TransfersScreen', () => {
  it('lists the transfers with their status and asks for the box that was chosen', async () => {
    render(<TransfersScreen activeBranchId={MAIN} />);
    expect(await screen.findByText('Main to East')).toBeTruthy();
    expect(screen.getByText(copy.status.IN_TRANSIT!)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: copy.boxes.in! }));
    await waitFor(() => expect(listMock).toHaveBeenLastCalledWith({ box: 'in', page: 1 }));
  });

  it('shows an empty message and a load error with a retry', async () => {
    listMock.mockResolvedValueOnce({ ok: false, status: 500, code: 'UNAVAILABLE' });
    render(<TransfersScreen activeBranchId={MAIN} />);
    const retry = await screen.findByRole('button', { name: staffCopy.states.retry });
    listMock.mockResolvedValue(ok({ page: 1, pageSize: 25, total: 0, items: [] }));
    fireEvent.click(retry);
    expect(await screen.findByText(copy.empty)).toBeTruthy();
  });

  it('the sender sees the batches and that the other branch must confirm, with no confirm button', async () => {
    getMock.mockResolvedValue(ok(detail()));
    render(<TransfersScreen activeBranchId={MAIN} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.open }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('LOT1')).toBeTruthy();
    expect(within(dialog).getByText(copy.detail.waiting)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: copy.detail.confirm })).toBeNull();
  });

  it('the receiver confirms with the numbers typed, and a number above what was sent is refused on screen', async () => {
    getMock.mockResolvedValue(ok(detail()));
    receiveMock.mockResolvedValue(
      ok(
        detail({
          status: 'RECEIVED_WITH_DIFFERENCE',
          difference: true,
          lines: [
            line({ quantityReceived: 16, received: { boxes: 0, packs: 1, units: 6 }, shortBy: 4 }),
            line({
              id: 'l2',
              lineNo: 2,
              quantityReceived: 10,
              received: { boxes: 0, packs: 1, units: 0 },
              shortBy: 0,
            }),
          ],
        }),
      ),
    );
    render(<TransfersScreen activeBranchId={EAST} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.open }));
    const dialog = await screen.findByRole('dialog');
    const first = (await within(dialog).findByLabelText(
      /Arrived.*Paracetamol LOT1/,
    )) as HTMLInputElement;
    expect(first.value).toBe('20');
    fireEvent.change(first, { target: { value: '21' } });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.detail.confirm }));
    expect(await within(dialog).findByText(copy.detail.invalidQuantity)).toBeTruthy();
    expect(receiveMock).not.toHaveBeenCalled();
    fireEvent.change(first, { target: { value: '16' } });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.detail.confirm }));
    await waitFor(() =>
      expect(receiveMock).toHaveBeenCalledWith('t1', [
        { lineId: 'l1', quantityReceived: 16 },
        { lineId: 'l2', quantityReceived: 10 },
      ]),
    );
    expect(await within(dialog).findByText(copy.status.RECEIVED_WITH_DIFFERENCE!)).toBeTruthy();
    expect(
      within(dialog).getByText(new RegExp(copy.detail.shortBy.replace('{n}', '4'))),
    ).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: copy.detail.confirm })).toBeNull();
  });

  it('a refused confirmation is shown in words', async () => {
    getMock.mockResolvedValue(ok(detail()));
    receiveMock.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'PHARMACY_CONFLICT',
      reason: 'MEDICINE_OFF_FOR_BRANCH',
      field: 'lines.1.medicineId',
    });
    render(<TransfersScreen activeBranchId={EAST} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.open }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: copy.detail.confirm }));
    expect(
      await within(dialog).findByText(
        staffCopy.pharmacy.stock.errors.itemPrefix
          .replace('{n}', '2')
          .replace('{text}', copy.errors.conflicts.MEDICINE_OFF_FOR_BRANCH!),
      ),
    ).toBeTruthy();
  });

  it('shows a notice for a difference, opens its transfer, and marks it read', async () => {
    noticesMock.mockResolvedValue(
      ok({
        page: 1,
        pageSize: 25,
        total: 1,
        unread: 1,
        items: [
          {
            id: 'n1',
            kind: 'TRANSFER_DIFFERENCE',
            referenceType: 'TRANSFER',
            referenceId: 't1',
            details: { linesShort: 1, unitsShort: 4 },
            createdAt: '2026-12-05T07:00:00.000Z',
            read: false,
          },
        ],
      }),
    );
    readMock.mockResolvedValue(ok({ id: 'n1', read: true }));
    getMock.mockResolvedValue(ok(detail()));
    render(<TransfersScreen activeBranchId={MAIN} />);
    expect(
      await screen.findByText(
        copy.notices.TRANSFER_DIFFERENCE!.replace('{lines}', '1').replace('{units}', '4'),
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: copy.notices.markRead! }));
    await waitFor(() => expect(readMock).toHaveBeenCalledWith('n1'));
    await waitFor(() => expect(screen.queryByText(copy.notices.title!)).toBeNull());
  });

  it('a new transfer needs a branch and an item, sends one keyed request, and opens the result', async () => {
    listMedicinesMock.mockResolvedValue(
      ok({
        items: [
          {
            id: 'm1',
            code: 'PCM',
            name: 'Paracetamol',
            active: true,
            unit: 'TABLET',
            packUnit: 'STRIP',
            packsPerBox: 5,
            unitsPerPack: 10,
          },
        ],
      }),
    );
    sendMock.mockResolvedValue(ok(detail()));
    getMock.mockResolvedValue(ok(detail()));
    render(<TransfersScreen activeBranchId={MAIN} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.newButton }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.send }));
    expect(await within(dialog).findByText(copy.form.needBranch)).toBeTruthy();
    fireEvent.change(await within(dialog).findByLabelText(copy.form.to), {
      target: { value: EAST },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.send }));
    expect(await within(dialog).findByText(copy.form.needItem)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(copy.form.medicineSearch), {
      target: { value: 'para' },
    });
    fireEvent.click(await within(dialog).findByText('Paracetamol', {}, { timeout: 3000 }));
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.send }));
    expect(await within(dialog).findByText(copy.form.needQuantity)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(copy.form.quantity), { target: { value: '2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.send }));
    await waitFor(() => expect(sendMock).toHaveBeenCalledTimes(1));
    const sent = sendMock.mock.calls[0]![0] as {
      toBranchId: string;
      lines: unknown[];
      idempotencyKey: string;
    };
    expect(sent.toBranchId).toBe(EAST);
    expect(sent.lines).toEqual([{ medicineId: 'm1', enteredUnit: 'BOX', enteredQuantity: 2 }]);
    expect(sent.idempotencyKey.length).toBeGreaterThanOrEqual(8);
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('t1'));
  });

  it('says so when no other branch runs the Pharmacy', async () => {
    destMock.mockResolvedValue(ok({ items: [] }));
    render(<TransfersScreen activeBranchId={MAIN} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.newButton }));
    expect(await screen.findByText(copy.form.toNone)).toBeTruthy();
  });
});
