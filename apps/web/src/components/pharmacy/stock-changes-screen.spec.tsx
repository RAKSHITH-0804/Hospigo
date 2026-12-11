import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StockChangesScreen } from '@/components/pharmacy/stock-changes-screen';
import { staffCopy } from '@/config/staff-copy';
import type { AuditDetail, AuditLine } from '@/lib/pharmacy/actions-types';
import type { BatchRow } from '@/lib/pharmacy/stock-types';

const writeOffMock = jest.fn();
const disposeMock = jest.fn();
const createReturnMock = jest.fn();
const listReturnsMock = jest.fn();
const getReturnMock = jest.fn();
const startMock = jest.fn();
const listAuditsMock = jest.fn();
const getAuditMock = jest.fn();
const countsMock = jest.fn();
const approveMock = jest.fn();
const cancelMock = jest.fn();
jest.mock('@/lib/pharmacy/actions-client', () => ({
  writeOffBatch: (...a: unknown[]) => writeOffMock(...a),
  disposeBatch: (...a: unknown[]) => disposeMock(...a),
  createReturn: (...a: unknown[]) => createReturnMock(...a),
  listReturns: (...a: unknown[]) => listReturnsMock(...a),
  getReturn: (...a: unknown[]) => getReturnMock(...a),
  startAudit: (...a: unknown[]) => startMock(...a),
  listAudits: (...a: unknown[]) => listAuditsMock(...a),
  getAudit: (...a: unknown[]) => getAuditMock(...a),
  saveCounts: (...a: unknown[]) => countsMock(...a),
  approveAudit: (...a: unknown[]) => approveMock(...a),
  cancelAudit: (...a: unknown[]) => cancelMock(...a),
}));
const listBatchesMock = jest.fn();
jest.mock('@/lib/pharmacy/stock-client', () => ({
  listBatches: (...a: unknown[]) => listBatchesMock(...a),
}));
const noticesMock = jest.fn();
const readMock = jest.fn();
jest.mock('@/lib/pharmacy/transfer-client', () => ({
  listNotices: (...a: unknown[]) => noticesMock(...a),
  markNoticeRead: (...a: unknown[]) => readMock(...a),
}));
const suppliersMock = jest.fn();
jest.mock('@/lib/pharmacy/supplier-client', () => ({
  listSuppliers: (...a: unknown[]) => suppliersMock(...a),
}));

const copy = staffCopy.pharmacy.actions;
const ok = (data: unknown) => ({ ok: true, data });
const fail = (over: Record<string, unknown>) => ({ ok: false, status: 409, code: 'X', ...over });

const batch = (over: Partial<BatchRow> = {}): BatchRow => ({
  id: 'b1',
  medicineId: 'm1',
  medicineCode: 'PCM',
  medicineName: 'Paracetamol',
  unit: 'TABLET',
  packUnit: 'STRIP',
  unitsPerPack: 10,
  packsPerBox: 5,
  batchNumber: 'LOT1',
  expiryDate: '2031-12-31',
  daysToExpiry: 1000,
  quantityUnits: 20,
  breakdown: { boxes: 0, packs: 2, units: 0 },
  mrpPerPackPaise: 20000,
  status: 'OK',
  expired: false,
  nearExpiry: false,
  ...over,
});
const batches = (items: BatchRow[]) =>
  ok({
    today: '2026-12-05',
    expiringSoonDays: 90,
    canSeeCost: false,
    page: 1,
    pageSize: 25,
    total: items.length,
    items,
  });
const line = (over: Partial<AuditLine> = {}): AuditLine => ({
  id: 'l1',
  lineNo: 1,
  medicineCode: 'PCM',
  medicineName: 'Paracetamol',
  unit: 'TABLET',
  packUnit: 'STRIP',
  packsPerBox: 5,
  unitsPerPack: 10,
  batchNumber: 'LOT1',
  expiryDate: '2031-12-31',
  systemUnits: 20,
  countedUnits: null,
  countSystemQuantity: null,
  difference: null,
  movedSince: false,
  ...over,
});
const audit = (over: Partial<AuditDetail> = {}): AuditDetail => ({
  id: 'a1',
  status: 'OPEN',
  note: null,
  createdAt: '2026-12-05T06:30:00.000Z',
  approvedAt: null,
  cancelledAt: null,
  lineCount: 1,
  countedCount: 0,
  differenceLines: 0,
  linesChanged: null,
  unitsPlus: null,
  unitsMinus: null,
  movedCount: 0,
  lines: [line()],
  ...over,
});
const auditList = (items: AuditDetail[]) =>
  ok({ page: 1, pageSize: 25, total: items.length, items });

beforeEach(() => {
  jest.resetAllMocks();
  noticesMock.mockResolvedValue(ok({ page: 1, pageSize: 25, total: 0, unread: 0, items: [] }));
  listBatchesMock.mockResolvedValue(batches([batch()]));
  listReturnsMock.mockResolvedValue(ok({ page: 1, pageSize: 25, total: 0, items: [] }));
  listAuditsMock.mockResolvedValue(auditList([]));
  suppliersMock.mockResolvedValue(ok({ items: [{ id: 's1', name: 'Medico Supplies' }] }));
});

const show = (props: Partial<Parameters<typeof StockChangesScreen>[0]> = {}) =>
  render(<StockChangesScreen canWriteOff canCount canAudit {...props} />);

describe('Stock changes screen', () => {
  it('shows only the sections the person may use', async () => {
    const { unmount } = show({ canWriteOff: false });
    expect(screen.queryByRole('button', { name: copy.sections.shelf! })).toBeNull();
    expect(await screen.findByText(copy.audit.description)).toBeTruthy();
    unmount();
    show({ canCount: false, canAudit: false });
    expect(screen.getByRole('button', { name: copy.sections.returns! })).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.sections.audit! })).toBeNull();
  });

  it('shows the notices of stock changes, not those of other kinds, and marks one read', async () => {
    noticesMock.mockResolvedValue(
      ok({
        page: 1,
        pageSize: 25,
        total: 2,
        unread: 2,
        items: [
          {
            id: 'n1',
            kind: 'STOCK_WRITE_OFF',
            referenceType: 'BATCH',
            referenceId: 'b1',
            details: { units: 4, batches: 1 },
            createdAt: '2026-12-05T06:30:00.000Z',
            read: false,
          },
          {
            id: 'n2',
            kind: 'TRANSFER_DIFFERENCE',
            referenceType: null,
            referenceId: null,
            details: {},
            createdAt: '2026-12-05T06:30:00.000Z',
            read: false,
          },
        ],
      }),
    );
    readMock.mockResolvedValue(ok({ id: 'n1', read: true }));
    show();
    expect(await screen.findByText('Stock was written off: 4 units.')).toBeTruthy();
    expect(screen.getAllByText(copy.notices.title!)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: copy.notices.markRead! }));
    await waitFor(() => expect(readMock).toHaveBeenCalledWith('n1'));
    await waitFor(() => expect(screen.queryByText('Stock was written off: 4 units.')).toBeNull());
  });

  describe('write-off and disposal', () => {
    it('needs units and a reason, then writes off with a key and shows the result', async () => {
      writeOffMock.mockResolvedValue(
        ok({
          replay: false,
          movementId: 'mv',
          batchNumber: 'LOT1',
          medicineName: 'Paracetamol',
          quantityAfter: 16,
        }),
      );
      show();
      fireEvent.click(await screen.findByRole('button', { name: copy.shelf.writeOff }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: copy.shelf.confirmWriteOff }));
      expect(await within(dialog).findByText(copy.shelf.needUnits)).toBeTruthy();
      fireEvent.change(within(dialog).getByLabelText(copy.shelf.units), { target: { value: '4' } });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.shelf.confirmWriteOff }));
      expect(await within(dialog).findByText(copy.shelf.needReason)).toBeTruthy();
      fireEvent.change(within(dialog).getByLabelText(copy.shelf.reason), {
        target: { value: 'Dropped' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.shelf.confirmWriteOff }));
      await waitFor(() => expect(writeOffMock).toHaveBeenCalledTimes(1));
      expect(writeOffMock.mock.calls[0]![0]).toMatchObject({
        batchId: 'b1',
        quantityUnits: 4,
        reason: 'Dropped',
      });
      expect(writeOffMock.mock.calls[0]![0].idempotencyKey).toMatch(/.{8,}/);
      expect(await screen.findByText('Done. Paracetamol, batch LOT1: 16 units left.')).toBeTruthy();
    });

    it('shows a calm sentence when the API refuses, and keeps the form open', async () => {
      writeOffMock.mockResolvedValue(
        fail({ code: 'PHARMACY_CONFLICT', reason: 'INSUFFICIENT_STOCK' }),
      );
      show();
      fireEvent.click(await screen.findByRole('button', { name: copy.shelf.writeOff }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(copy.shelf.units), {
        target: { value: '99' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.shelf.reason), {
        target: { value: 'x' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.shelf.confirmWriteOff }));
      expect(
        await within(dialog).findByText(copy.errors.conflicts.INSUFFICIENT_STOCK!),
      ).toBeTruthy();
    });

    it('offers Dispose only for an expired batch, and the quantity may stay empty', async () => {
      listBatchesMock.mockResolvedValue(
        batches([
          batch({ id: 'fresh', batchNumber: 'FRESH' }),
          batch({ id: 'old', batchNumber: 'OLD', expired: true, status: 'EXPIRED' }),
        ]),
      );
      disposeMock.mockResolvedValue(
        ok({
          replay: false,
          movementId: 'mv',
          batchNumber: 'OLD',
          medicineName: 'Paracetamol',
          quantityAfter: 0,
        }),
      );
      show();
      const dispose = await screen.findAllByRole('button', { name: copy.shelf.dispose });
      expect(dispose).toHaveLength(1);
      fireEvent.click(dispose[0]!);
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: copy.shelf.confirmDispose }));
      await waitFor(() => expect(disposeMock).toHaveBeenCalledTimes(1));
      expect(disposeMock.mock.calls[0]![0]).toMatchObject({ batchId: 'old' });
      expect(disposeMock.mock.calls[0]![0]).not.toHaveProperty('quantityUnits');
    });
  });

  describe('supplier returns', () => {
    it('needs a supplier, a batch, units and a reason for each, then saves', async () => {
      createReturnMock.mockResolvedValue(
        ok({
          id: 'r1',
          supplier: { id: 's1', code: 'S', name: 'Medico Supplies' },
          creditNoteNo: null,
          note: null,
          createdAt: '2026-12-05T06:30:00.000Z',
          unitsReturned: 5,
          lines: [],
        }),
      );
      getReturnMock.mockResolvedValue(
        ok({
          id: 'r1',
          supplier: { id: 's1', code: 'S', name: 'Medico Supplies' },
          creditNoteNo: null,
          note: null,
          createdAt: '2026-12-05T06:30:00.000Z',
          unitsReturned: 5,
          lines: [],
        }),
      );
      show();
      fireEvent.click(await screen.findByRole('button', { name: copy.sections.returns! }));
      fireEvent.click(await screen.findByRole('button', { name: copy.returns.newButton }));
      const dialog = await screen.findByRole('dialog');
      const save = () =>
        fireEvent.click(within(dialog).getByRole('button', { name: copy.returns.form.save }));
      save();
      expect(await within(dialog).findByText(copy.returns.form.needSupplier)).toBeTruthy();
      await within(dialog).findByRole('option', { name: 'Medico Supplies' });
      fireEvent.change(within(dialog).getByLabelText(copy.returns.form.supplier), {
        target: { value: 's1' },
      });
      save();
      expect(await within(dialog).findByText(copy.returns.form.needItem)).toBeTruthy();
      fireEvent.change(within(dialog).getByLabelText(copy.returns.form.batchSearch), {
        target: { value: 'LOT' },
      });
      fireEvent.click(await within(dialog).findByRole('button', { name: /Paracetamol/ }));
      save();
      expect(await within(dialog).findByText(copy.returns.form.needUnits)).toBeTruthy();
      fireEvent.change(within(dialog).getByLabelText(copy.returns.form.units), {
        target: { value: '5' },
      });
      save();
      expect(await within(dialog).findByText(copy.returns.form.needReason)).toBeTruthy();
      fireEvent.change(within(dialog).getByLabelText(copy.returns.form.reason), {
        target: { value: 'Recall' },
      });
      save();
      await waitFor(() => expect(createReturnMock).toHaveBeenCalledTimes(1));
      expect(createReturnMock.mock.calls[0]![0]).toMatchObject({
        supplierId: 's1',
        lines: [{ batchId: 'b1', quantityUnits: 5, reason: 'Recall' }],
      });
    });
  });

  describe('stock audit', () => {
    const toAudit = async (props: Partial<Parameters<typeof StockChangesScreen>[0]> = {}) => {
      show({ canWriteOff: false, ...props });
      return screen.findByText(copy.audit.description);
    };

    it('does not offer Start while the list is still loading, and never when an audit is already open', async () => {
      let release: (v: unknown) => void = () => undefined;
      listAuditsMock.mockReturnValue(new Promise((resolve) => (release = resolve)));
      await toAudit();
      expect(screen.queryByRole('button', { name: copy.audit.start })).toBeNull();
      release(auditList([audit()]));
      expect(await screen.findByText(copy.audit.openTitle)).toBeTruthy();
      expect(screen.queryByRole('button', { name: copy.audit.start })).toBeNull();
    });

    it('starts an audit and opens its count sheet', async () => {
      startMock.mockResolvedValue(ok(audit()));
      getAuditMock.mockResolvedValue(ok(audit()));
      listAuditsMock.mockResolvedValue(auditList([]));
      await toAudit();
      fireEvent.click(await screen.findByRole('button', { name: copy.audit.start }));
      await waitFor(() =>
        expect(startMock).toHaveBeenCalledWith({
          note: '',
          q: '',
          category: '',
          letterFrom: '',
          letterTo: '',
        }),
      );
      expect(await screen.findByRole('dialog')).toBeTruthy();
      expect(await screen.findByLabelText(/Counted: Paracetamol LOT1/)).toBeTruthy();
    });

    it('a negative batch is listed with its minus figure and the Negative stock badge, and can be counted', async () => {
      startMock.mockResolvedValue(ok(audit({ lines: [line({ systemUnits: -10 })] })));
      getAuditMock.mockResolvedValue(ok(audit({ lines: [line({ systemUnits: -10 })] })));
      await toAudit();
      fireEvent.click(await screen.findByRole('button', { name: copy.audit.start }));
      const dialog = await screen.findByRole('dialog');
      expect((await within(dialog).findByTestId('audit-negative')).textContent).toBe('−10');
      expect(within(dialog).getByText(staffCopy.pharmacy.stock.shelf.negative)).toBeTruthy();
      expect(await within(dialog).findByLabelText(/Counted: Paracetamol LOT1/)).toBeTruthy();
    });

    it('starts an audit for a selection: a name, a form and a range of letters', async () => {
      startMock.mockResolvedValue(ok(audit()));
      getAuditMock.mockResolvedValue(ok(audit()));
      await toAudit();
      fireEvent.change(await screen.findByLabelText(copy.audit.selectionSearch), {
        target: { value: 'para' },
      });
      fireEvent.change(screen.getByLabelText(copy.audit.selectionCategory), {
        target: { value: 'Tablet' },
      });
      fireEvent.change(screen.getByLabelText(copy.audit.selectionFrom), { target: { value: 'C' } });
      fireEvent.change(screen.getByLabelText(copy.audit.selectionTo), { target: { value: 'F' } });
      fireEvent.click(screen.getByRole('button', { name: copy.audit.start }));
      await waitFor(() =>
        expect(startMock).toHaveBeenCalledWith({
          note: '',
          q: 'para',
          category: 'Tablet',
          letterFrom: 'C',
          letterTo: 'F',
        }),
      );
    });

    it('points to the selection when the audit would be too big', async () => {
      startMock.mockResolvedValue(fail({ code: 'PHARMACY_CONFLICT', reason: 'TOO_MANY_BATCHES' }));
      await toAudit();
      fireEvent.click(await screen.findByRole('button', { name: copy.audit.start }));
      expect(await screen.findByText(copy.errors.conflicts.TOO_MANY_BATCHES!)).toBeTruthy();
      expect(copy.errors.conflicts.TOO_MANY_BATCHES).toMatch(/narrower selection/);
    });

    it('marks a batch that moved after its count, blocks approval, and a recount is sent even with the same number', async () => {
      const moved = audit({
        countedCount: 1,
        differenceLines: 0,
        movedCount: 1,
        lines: [
          line({ countedUnits: 15, countSystemQuantity: 15, difference: 0, movedSince: true }),
        ],
      });
      listAuditsMock.mockResolvedValue(auditList([moved]));
      getAuditMock.mockResolvedValue(ok(moved));
      countsMock.mockResolvedValue(
        ok(
          audit({
            countedCount: 1,
            lines: [line({ countedUnits: 15, countSystemQuantity: 12, difference: 3 })],
          }),
        ),
      );
      await toAudit();
      fireEvent.click((await screen.findAllByRole('button', { name: copy.audit.open }))[0]!);
      const dialog = await screen.findByRole('dialog');
      expect(await within(dialog).findByText(copy.audit.movedSince)).toBeTruthy();
      expect(within(dialog).getByText(copy.audit.movedWarning.replace('{n}', '1'))).toBeTruthy();
      expect(
        (within(dialog).getByRole('button', { name: copy.audit.approve }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      const input = within(dialog).getByLabelText(/Counted: Paracetamol LOT1/) as HTMLInputElement;
      expect(input.value).toBe(''); // it has to be counted again, not kept
      fireEvent.click(within(dialog).getByRole('button', { name: copy.audit.recount }));
      fireEvent.change(input, { target: { value: '15' } });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.audit.saveCounts }));
      await waitFor(() =>
        expect(countsMock).toHaveBeenCalledWith('a1', [{ lineId: 'l1', countedUnits: 15 }]),
      );
    });

    it('saves only what was typed, refuses a bad count, and blocks approval until saved', async () => {
      listAuditsMock.mockResolvedValue(auditList([audit()]));
      getAuditMock.mockResolvedValue(ok(audit()));
      countsMock.mockResolvedValue(
        ok(
          audit({
            countedCount: 1,
            differenceLines: 1,
            lines: [line({ countedUnits: 17, difference: -3 })],
          }),
        ),
      );
      approveMock.mockResolvedValue(
        ok(audit({ status: 'APPROVED', linesChanged: 1, unitsPlus: 0, unitsMinus: 3 })),
      );
      await toAudit();
      fireEvent.click((await screen.findAllByRole('button', { name: copy.audit.open }))[0]!);
      const dialog = await screen.findByRole('dialog');
      const input = await within(dialog).findByLabelText(/Counted: Paracetamol LOT1/);
      fireEvent.click(within(dialog).getByRole('button', { name: copy.audit.saveCounts }));
      expect(await within(dialog).findByText(copy.audit.nothingToSave)).toBeTruthy();
      fireEvent.change(input, { target: { value: 'abc' } });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.audit.saveCounts }));
      expect(await within(dialog).findByText(copy.audit.needCount)).toBeTruthy();
      fireEvent.change(input, { target: { value: '17' } });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.audit.approve }));
      expect(await within(dialog).findByText(copy.audit.unsaved)).toBeTruthy();
      expect(approveMock).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByRole('button', { name: copy.audit.saveCounts }));
      await waitFor(() =>
        expect(countsMock).toHaveBeenCalledWith('a1', [{ lineId: 'l1', countedUnits: 17 }]),
      );
      expect(await within(dialog).findByText(copy.audit.saved)).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: copy.audit.approve }));
      await waitFor(() => expect(approveMock).toHaveBeenCalledWith('a1'));
      await waitFor(() =>
        expect(within(dialog).queryByRole('button', { name: copy.audit.approve })).toBeNull(),
      );
    });

    it('a person who may count but not approve sees no approve or cancel button', async () => {
      listAuditsMock.mockResolvedValue(auditList([audit()]));
      getAuditMock.mockResolvedValue(ok(audit()));
      await toAudit({ canAudit: false });
      fireEvent.click((await screen.findAllByRole('button', { name: copy.audit.open }))[0]!);
      const dialog = await screen.findByRole('dialog');
      await within(dialog).findByRole('button', { name: copy.audit.saveCounts });
      expect(within(dialog).queryByRole('button', { name: copy.audit.approve })).toBeNull();
      expect(within(dialog).queryByRole('button', { name: copy.audit.cancelAudit })).toBeNull();
    });

    it('explains a refused approval and leaves the audit open', async () => {
      listAuditsMock.mockResolvedValue(auditList([audit()]));
      getAuditMock.mockResolvedValue(ok(audit()));
      approveMock.mockResolvedValue(
        fail({ code: 'PHARMACY_CONFLICT', reason: 'STOCK_MOVED_SINCE_COUNT' }),
      );
      await toAudit();
      fireEvent.click((await screen.findAllByRole('button', { name: copy.audit.open }))[0]!);
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(await within(dialog).findByRole('button', { name: copy.audit.approve }));
      expect(
        await within(dialog).findByText(copy.errors.conflicts.STOCK_MOVED_SINCE_COUNT!),
      ).toBeTruthy();
      expect(within(dialog).getByRole('button', { name: copy.audit.saveCounts })).toBeTruthy();
    });
  });
});
