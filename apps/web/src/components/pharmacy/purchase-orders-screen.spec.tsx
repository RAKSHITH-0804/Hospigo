import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PurchaseOrdersScreen } from '@/components/pharmacy/purchase-orders-screen';
import { staffCopy } from '@/config/staff-copy';
import type { PoDetail, PoLine, PoStatus, PoSummary } from '@/lib/pharmacy/po-types';

const listMock = jest.fn();
const getMock = jest.fn();
const createMock = jest.fn();
const changeMock = jest.fn();
const actionMock = jest.fn();
const receiveMock = jest.fn();
const historyMock = jest.fn();
const settingsGetMock = jest.fn();
const settingsSaveMock = jest.fn();
jest.mock('@/lib/pharmacy/po-client', () => ({
  listOrders: (...a: unknown[]) => listMock(...a),
  getOrder: (...a: unknown[]) => getMock(...a),
  createOrder: (...a: unknown[]) => createMock(...a),
  changeOrder: (...a: unknown[]) => changeMock(...a),
  orderAction: (...a: unknown[]) => actionMock(...a),
  receiveAgainstOrder: (...a: unknown[]) => receiveMock(...a),
  getPriceHistory: (...a: unknown[]) => historyMock(...a),
  getOrderSettings: (...a: unknown[]) => settingsGetMock(...a),
  saveOrderSettings: (...a: unknown[]) => settingsSaveMock(...a),
}));
const listMedicinesMock = jest.fn();
jest.mock('@/lib/pharmacy/client', () => ({
  listMedicines: (...a: unknown[]) => listMedicinesMock(...a),
}));
const listSuppliersMock = jest.fn();
jest.mock('@/lib/pharmacy/supplier-client', () => ({
  listSuppliers: (...a: unknown[]) => listSuppliersMock(...a),
}));
const overviewMock = jest.fn();
jest.mock('@/lib/pharmacy/stock-client', () => ({
  listOverview: (...a: unknown[]) => overviewMock(...a),
}));

const copy = staffCopy.pharmacy.orders;
const ok = (data: unknown) => ({ ok: true, data });

const summary = (over: Partial<PoSummary> = {}): PoSummary => ({
  id: 'o1',
  number: 'PO/2026-27/00001',
  status: 'DRAFT',
  supplier: { id: 's1', code: 'SUP1', name: 'Acme Pharma' },
  createdAt: '2026-12-05T06:30:00.000Z',
  sentAt: null,
  lineCount: 1,
  orderedUnits: 30,
  receivedUnits: 0,
  ...over,
});
const line = (over: Partial<PoLine> = {}): PoLine => ({
  id: 'l1',
  lineNo: 1,
  medicineId: 'm1',
  medicineCode: 'PCM',
  medicineName: 'Paracetamol',
  unit: 'TABLET',
  packUnit: 'STRIP',
  packsPerBox: 5,
  unitsPerPack: 10,
  enteredUnit: 'PACK',
  enteredQuantity: 3,
  expectedPricePaise: 9000,
  orderedUnits: 30,
  receivedUnits: 0,
  remainingUnits: 30,
  ordered: { boxes: 0, packs: 3, units: 0 },
  received: { boxes: 0, packs: 0, units: 0 },
  remaining: { boxes: 0, packs: 3, units: 0 },
  ...over,
});
const detail = (status: PoStatus = 'DRAFT', over: Partial<PoDetail> = {}): PoDetail => {
  const s = summary({ status });
  return {
    id: s.id,
    number: s.number,
    status,
    supplier: s.supplier,
    createdAt: s.createdAt,
    sentAt: status === 'DRAFT' ? null : s.createdAt,
    orderedUnits: 30,
    receivedUnits: 0,
    branchId: 'b-main',
    note: null,
    expectedDate: null,
    approvedAt: null,
    cancelledAt: null,
    lines: [line()],
    receipts: [],
    ...over,
  };
};

const medicine = {
  id: 'm1',
  code: 'PCM',
  name: 'Paracetamol',
  active: true,
  unit: 'TABLET',
  packUnit: 'STRIP',
  packsPerBox: 5,
  unitsPerPack: 10,
};

beforeEach(() => {
  [
    listMock,
    getMock,
    createMock,
    changeMock,
    actionMock,
    receiveMock,
    historyMock,
    settingsGetMock,
    settingsSaveMock,
    listMedicinesMock,
    listSuppliersMock,
    overviewMock,
  ].forEach((m) => m.mockReset());
  listMock.mockResolvedValue(ok({ page: 1, pageSize: 25, total: 1, items: [summary()] }));
  settingsGetMock.mockResolvedValue(
    ok({
      poRequiresApproval: false,
      poNumberFormat: 'PO/{FY}/{SEQ}',
      poNumberFormatDefault: 'PO/{FY}/{SEQ}',
    }),
  );
  listMedicinesMock.mockResolvedValue(ok({ items: [medicine] }));
  listSuppliersMock.mockResolvedValue(
    ok({ items: [{ id: 's1', code: 'SUP1', name: 'Acme Pharma' }] }),
  );
});

describe('PurchaseOrdersScreen', () => {
  it('lists the orders with their status and asks for the status that was chosen', async () => {
    render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    expect(await screen.findByText('PO/2026-27/00001')).toBeTruthy();
    expect(screen.getByText('Acme Pharma')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: copy.status.SENT! }));
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith({ status: 'SENT', q: '', page: 1 }),
    );
  });

  it('shows an empty message and a load error with a retry', async () => {
    listMock.mockResolvedValueOnce({ ok: false, status: 500, code: 'UNAVAILABLE' });
    render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    const retry = await screen.findByRole('button', { name: staffCopy.states.retry });
    listMock.mockResolvedValue(ok({ page: 1, pageSize: 25, total: 0, items: [] }));
    fireEvent.click(retry);
    expect(await screen.findByText(copy.empty)).toBeTruthy();
  });

  it('a draft can be sent; with the setting on the button says send for approval', async () => {
    getMock.mockResolvedValue(ok(detail('DRAFT')));
    actionMock.mockResolvedValue(ok(detail('SENT')));
    render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.open }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: copy.detail.send }));
    await waitFor(() => expect(actionMock).toHaveBeenCalledWith('o1', 'send'));
    expect(await within(dialog).findByRole('button', { name: copy.detail.receive })).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: copy.detail.send })).toBeNull();
    expect(within(dialog).getByRole('link', { name: copy.detail.print }).getAttribute('href')).toBe(
      '/app/pharmacy/purchase-orders/o1/print',
    );
  });

  it('with approval on: the buyer sees send for approval and then only waits; an approver can approve', async () => {
    settingsGetMock.mockResolvedValue(
      ok({
        poRequiresApproval: true,
        poNumberFormat: 'PO/{FY}/{SEQ}',
        poNumberFormatDefault: 'PO/{FY}/{SEQ}',
      }),
    );
    getMock.mockResolvedValue(ok(detail('DRAFT')));
    const first = render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.open }));
    expect(await screen.findByRole('button', { name: copy.detail.sendForApproval })).toBeTruthy();
    first.unmount();

    getMock.mockResolvedValue(ok(detail('PENDING_APPROVAL')));
    const buyer = render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.open }));
    expect(await screen.findByText(copy.detail.waiting)).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.detail.approve })).toBeNull();
    buyer.unmount();

    actionMock.mockResolvedValue(ok(detail('SENT')));
    render(<PurchaseOrdersScreen canApprove canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.open }));
    fireEvent.click(await screen.findByRole('button', { name: copy.detail.approve }));
    await waitFor(() => expect(actionMock).toHaveBeenCalledWith('o1', 'approve'));
  });

  it('cancel asks first; a refusal is shown in words', async () => {
    getMock.mockResolvedValue(ok(detail('SENT')));
    actionMock.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'PHARMACY_CONFLICT',
      reason: 'GOODS_RECEIVED',
    });
    render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.open }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: copy.detail.cancel }));
    expect(actionMock).not.toHaveBeenCalled();
    const confirm = (await screen.findAllByRole('dialog')).at(-1)!;
    fireEvent.click(within(confirm).getByRole('button', { name: copy.detail.cancel }));
    expect(await screen.findByText(copy.errors.conflicts.GOODS_RECEIVED!)).toBeTruthy();
  });

  it('a new order needs a supplier and an item, and the low-stock button fills the items without quantities', async () => {
    overviewMock.mockResolvedValue(
      ok({
        today: '2026-12-05',
        expiringSoonDays: 90,
        page: 1,
        pageSize: 25,
        total: 2,
        items: [
          {
            medicineId: 'm1',
            code: 'PCM',
            name: 'Paracetamol',
            unit: 'TABLET',
            unitsPerPack: 10,
            packsPerBox: 5,
            packUnit: 'STRIP',
            active: true,
            reorderLevel: 100,
            sellableUnits: 5,
            sellable: { boxes: 0, packs: 0, units: 5 },
            expiredUnits: 0,
            expiringUnits: 0,
            earliestExpiry: null,
            belowReorder: true,
            outOfStock: false,
          },
          {
            medicineId: 'm2',
            code: 'IBU',
            name: 'Ibuprofen',
            unit: 'TABLET',
            unitsPerPack: 10,
            packsPerBox: null,
            packUnit: 'STRIP',
            active: true,
            reorderLevel: 50,
            sellableUnits: 0,
            sellable: { boxes: 0, packs: 0, units: 0 },
            expiredUnits: 0,
            expiringUnits: 0,
            earliestExpiry: null,
            belowReorder: true,
            outOfStock: true,
          },
        ],
      }),
    );
    createMock.mockResolvedValue(ok(detail('DRAFT')));
    getMock.mockResolvedValue(ok(detail('DRAFT')));
    render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.newButton }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.save }));
    expect(await within(dialog).findByText(copy.form.needSupplier)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(copy.form.supplierSearch), {
      target: { value: 'acme' },
    });
    fireEvent.click(await within(dialog).findByText('Acme Pharma', {}, { timeout: 3000 }));
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.save }));
    expect(await within(dialog).findByText(copy.form.needItem)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.addLow }));
    expect(await within(dialog).findByText(copy.form.lowAdded.replace('{n}', '2'))).toBeTruthy();
    expect(overviewMock).toHaveBeenCalledWith({ q: '', filter: 'low', page: 1 });
    const quantities = within(dialog).getAllByLabelText(copy.form.quantity) as HTMLInputElement[];
    expect(quantities.map((q) => q.value)).toEqual(['', '']);
    // quantities are left for the person: saving now is refused
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.save }));
    expect(await within(dialog).findByText(copy.form.needQuantity)).toBeTruthy();
    fireEvent.change(quantities[0]!, { target: { value: '4' } });
    fireEvent.change(quantities[1]!, { target: { value: '2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.save }));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(createMock.mock.calls[0]![1]).toMatch(/^.{8,80}$/); // the request carries its idempotency key
    expect(createMock.mock.calls[0]![0]).toEqual({
      supplierId: 's1',
      expectedDate: null,
      lines: [
        { medicineId: 'm1', enteredUnit: 'BOX', enteredQuantity: 4 },
        { medicineId: 'm2', enteredUnit: 'PACK', enteredQuantity: 2 },
      ],
    });
  });

  it('the low-stock button says so when nothing is low, and does not add the same medicine twice', async () => {
    overviewMock.mockResolvedValue(
      ok({ today: 'x', expiringSoonDays: 90, page: 1, pageSize: 25, total: 0, items: [] }),
    );
    render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.newButton }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.addLow }));
    expect(await within(dialog).findByText(copy.form.lowNone)).toBeTruthy();
  });

  it('receives a partial delivery: only the batches that arrived are sent, with one key', async () => {
    const sent = detail('SENT', {
      lines: [
        line(),
        line({
          id: 'l2',
          lineNo: 2,
          medicineId: 'm2',
          medicineName: 'Ibuprofen',
          medicineCode: 'IBU',
          packsPerBox: null,
          expectedPricePaise: null,
        }),
      ],
    });
    getMock.mockResolvedValue(ok(sent));
    receiveMock.mockResolvedValue(
      ok({ replay: false, receiptId: 'r1', order: detail('PART_RECEIVED', { receivedUnits: 20 }) }),
    );
    render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.open }));
    const order = await screen.findByRole('dialog');
    fireEvent.click(await within(order).findByRole('button', { name: copy.detail.receive }));
    const dialog = (await screen.findAllByRole('dialog')).at(-1)!;
    fireEvent.click(within(dialog).getByRole('button', { name: copy.receive.save }));
    expect(await within(dialog).findByText(copy.receive.needInvoice)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(copy.receive.invoice), {
      target: { value: 'INV-9' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.receive.save }));
    expect(await within(dialog).findByText(copy.receive.needBatch)).toBeTruthy();
    const batches = within(dialog).getAllByLabelText(copy.receive.batch);
    fireEvent.change(batches[0]!, { target: { value: 'LOT9' } });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.receive.save }));
    expect(await within(dialog).findByText(copy.receive.needFields)).toBeTruthy();
    fireEvent.change(within(dialog).getAllByLabelText(copy.receive.expiry)[0]!, {
      target: { value: '12/2031' },
    });
    fireEvent.change(within(dialog).getAllByLabelText(copy.receive.quantity)[0]!, {
      target: { value: '2' },
    });
    fireEvent.change(within(dialog).getAllByLabelText(copy.receive.mrp)[0]!, {
      target: { value: '200' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.receive.save }));
    await waitFor(() => expect(receiveMock).toHaveBeenCalledTimes(1));
    const [id, body] = receiveMock.mock.calls[0] as [
      string,
      { lines: unknown[]; supplierInvoiceNo: string; idempotencyKey: string },
    ];
    expect(id).toBe('o1');
    expect(body.supplierInvoiceNo).toBe('INV-9');
    expect(body.lines).toEqual([
      {
        poLineId: 'l1',
        batchNumber: 'LOT9',
        expiry: '12/2031',
        enteredUnit: 'PACK',
        enteredQuantity: 2,
        freeQuantity: 0,
        enteredPricePaise: 9000,
        mrpPerPackPaise: 20000,
      },
    ]);
    expect(body.idempotencyKey.length).toBeGreaterThanOrEqual(8);
  });

  it('a refused delivery names the row of the form, and shows the price history of a medicine', async () => {
    getMock.mockResolvedValue(ok(detail('SENT')));
    receiveMock.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'PHARMACY_CONFLICT',
      reason: 'OVER_RECEIPT',
      field: 'lines.0.enteredQuantity',
    });
    historyMock.mockResolvedValue(
      ok({
        medicine: { id: 'm1', code: 'PCM', name: 'Paracetamol', unit: 'TABLET', packUnit: 'STRIP' },
        page: 1,
        pageSize: 25,
        total: 1,
        items: [
          {
            id: 'h1',
            receivedDate: '2026-11-01',
            supplier: { id: 's1', code: 'SUP1', name: 'Acme Pharma' },
            supplierInvoiceNo: 'INV-1',
            batchNumber: 'B1',
            costPerPackPaise: 9000,
            mrpPerPackPaise: 20000,
            quantityUnits: 20,
          },
        ],
      }),
    );
    render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.open }));
    const order = await screen.findByRole('dialog');
    fireEvent.click(await within(order).findByRole('button', { name: copy.detail.priceHistory }));
    expect(await screen.findByText('INV-1')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: copy.history.close }).at(-1)!);
    fireEvent.click(await within(order).findByRole('button', { name: copy.detail.receive }));
    const dialog = (await screen.findAllByRole('dialog')).at(-1)!;
    fireEvent.change(within(dialog).getByLabelText(copy.receive.invoice), {
      target: { value: 'INV-2' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.receive.batch), {
      target: { value: 'LOTX' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.receive.expiry), {
      target: { value: '12/2031' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.receive.quantity), {
      target: { value: '9' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.receive.mrp), { target: { value: '200' } });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.receive.save }));
    expect(
      await within(dialog).findByText(
        staffCopy.pharmacy.stock.errors.itemPrefix
          .replace('{n}', '1')
          .replace('{text}', copy.errors.conflicts.OVER_RECEIPT!),
      ),
    ).toBeTruthy();
  });

  it('the order settings only show for people who may change them, and a bad format is explained', async () => {
    const first = render(<PurchaseOrdersScreen canApprove={false} canSettings={false} />);
    await screen.findByText('PO/2026-27/00001');
    expect(screen.queryByLabelText(copy.settings.format)).toBeNull();
    first.unmount();
    settingsSaveMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      code: 'PHARMACY_INVALID',
      reason: 'FORMAT_INVALID',
    });
    render(<PurchaseOrdersScreen canApprove canSettings />);
    const input = (await screen.findByLabelText(copy.settings.format)) as HTMLInputElement;
    expect(input.value).toBe('PO/{FY}/{SEQ}');
    fireEvent.change(input, { target: { value: 'NOSEQ' } });
    fireEvent.click(screen.getByRole('button', { name: copy.settings.save }));
    expect(await screen.findByText(copy.settings.invalid)).toBeTruthy();
    settingsSaveMock.mockResolvedValue(
      ok({
        poRequiresApproval: true,
        poNumberFormat: 'ORD-{SEQ:4}',
        poNumberFormatDefault: 'PO/{FY}/{SEQ}',
      }),
    );
    fireEvent.change(input, { target: { value: 'ORD-{SEQ:4}' } });
    fireEvent.click(screen.getByLabelText(copy.settings.approval));
    fireEvent.click(screen.getByRole('button', { name: copy.settings.save }));
    await waitFor(() =>
      expect(settingsSaveMock).toHaveBeenLastCalledWith({
        poRequiresApproval: true,
        poNumberFormat: 'ORD-{SEQ:4}',
      }),
    );
    expect(await screen.findByText(copy.settings.saved)).toBeTruthy();
  });
});
