import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StockScreen } from '@/components/pharmacy/stock-screen';
import { staffCopy } from '@/config/staff-copy';
import type {
  BatchDetail,
  BatchRow,
  OverviewResponse,
  OverviewRow,
} from '@/lib/pharmacy/stock-types';

const overviewMock = jest.fn();
const batchesMock = jest.fn();
const receiptsMock = jest.fn();
const getBatchMock = jest.fn();
const adjustMock = jest.fn();
const previewMock = jest.fn();
const saveReceiptMock = jest.fn();
const settingsMock = jest.fn();
jest.mock('@/lib/pharmacy/stock-client', () => ({
  listOverview: (...a: unknown[]) => overviewMock(...a),
  listBatches: (...a: unknown[]) => batchesMock(...a),
  listReceipts: (...a: unknown[]) => receiptsMock(...a),
  getBatch: (...a: unknown[]) => getBatchMock(...a),
  adjustBatch: (...a: unknown[]) => adjustMock(...a),
  previewReceipt: (...a: unknown[]) => previewMock(...a),
  saveReceipt: (...a: unknown[]) => saveReceiptMock(...a),
  getReceipt: jest.fn(),
  saveStockSettings: (...a: unknown[]) => settingsMock(...a),
}));
const listMedicinesMock = jest.fn();
jest.mock('@/lib/pharmacy/client', () => ({
  listMedicines: (...a: unknown[]) => listMedicinesMock(...a),
}));
const listSuppliersMock = jest.fn();
jest.mock('@/lib/pharmacy/supplier-client', () => ({
  listSuppliers: (...a: unknown[]) => listSuppliersMock(...a),
}));

const copy = staffCopy.pharmacy.stock;

const shelfRow = (over: Partial<OverviewRow> = {}): OverviewRow => ({
  medicineId: 'm1',
  code: 'PCM500',
  name: 'Paracetamol 500 mg',
  unit: 'TABLET',
  unitsPerPack: 15,
  packsPerBox: 10,
  packUnit: 'STRIP',
  active: true,
  reorderLevel: 100,
  sellableUnits: 757,
  sellable: { boxes: 5, packs: 0, units: 7 },
  expiredUnits: 0,
  expiringUnits: 0,
  earliestExpiry: '2027-12-31',
  belowReorder: false,
  outOfStock: false,
  ...over,
});
const overview = (items: OverviewRow[]): OverviewResponse => ({
  today: '2026-12-04',
  expiringSoonDays: 90,
  page: 1,
  pageSize: 25,
  total: items.length,
  items,
});

const batchRow = (over: Partial<BatchRow> = {}): BatchRow => ({
  id: 'b1',
  medicineId: 'm1',
  medicineCode: 'PCM500',
  medicineName: 'Paracetamol 500 mg',
  unit: 'TABLET',
  packUnit: 'STRIP',
  unitsPerPack: 15,
  packsPerBox: 10,
  batchNumber: 'B-77',
  expiryDate: '2027-12-31',
  daysToExpiry: 392,
  quantityUnits: 757,
  breakdown: { boxes: 5, packs: 0, units: 7 },
  mrpPerPackPaise: 15050,
  costPerPackPaise: 10000,
  status: 'OK',
  expired: false,
  nearExpiry: false,
  ...over,
});
const detail = (over: Partial<BatchDetail> = {}): BatchDetail => ({
  ...batchRow(),
  canSeeCost: true,
  movements: [
    {
      id: 'mv1',
      type: 'PURCHASE',
      quantityDelta: 757,
      quantityAfter: 757,
      reason: null,
      referenceType: null,
      referenceId: null,
      receiptId: 'r1',
      createdAt: '2026-12-03T10:00:00.000Z',
      createdBy: null,
    },
  ],
  ...over,
});

const renderScreen = (
  props: Partial<React.ComponentProps<typeof StockScreen>> = {},
  items = [shelfRow()],
) =>
  render(
    <StockScreen
      initial={overview(items)}
      initialErrorCode={null}
      canReceive
      canAdjust
      canSettings
      {...props}
    />,
  );

beforeEach(() => {
  [
    overviewMock,
    batchesMock,
    receiptsMock,
    getBatchMock,
    adjustMock,
    previewMock,
    saveReceiptMock,
    settingsMock,
    listMedicinesMock,
    listSuppliersMock,
  ].forEach((m) => m.mockReset());
});

describe('StockScreen shelf view', () => {
  it('shows the stock the way the shelf is counted, from the API breakdown', () => {
    renderScreen();
    const table = screen.getByRole('table', { name: copy.views.shelf });
    expect(within(table).getByText('Paracetamol 500 mg')).toBeTruthy();
    expect(within(table).getByText('5 boxes · 7 tablets')).toBeTruthy();
    expect(within(table).getByText('757 tablets in all')).toBeTruthy();
    expect(within(table).getByText('31/12/2027')).toBeTruthy();
    expect(within(table).getByText(copy.shelf.ok)).toBeTruthy();
  });

  it('flags low and out-of-stock rows with words, not colour alone', () => {
    renderScreen({}, [
      shelfRow({ medicineId: 'a', code: 'A', name: 'Low one', belowReorder: true }),
      shelfRow({ medicineId: 'b', code: 'B', name: 'Gone one', outOfStock: true }),
      shelfRow({ medicineId: 'c', code: 'C', name: 'Off one', active: false }),
    ]);
    const table = screen.getByRole('table', { name: copy.views.shelf });
    expect(within(table).getByText(copy.shelf.low)).toBeTruthy();
    expect(within(table).getByText(copy.shelf.out)).toBeTruthy();
    expect(within(table).getByText(copy.shelf.inactive)).toBeTruthy();
  });

  it('an empty cell shows a dash to the eye and "Column: none" to a screen reader', () => {
    renderScreen({}, [shelfRow({ earliestExpiry: null })]);
    const table = screen.getByRole('table', { name: copy.views.shelf });
    for (const column of [
      copy.shelf.columns.expiringSoon,
      copy.shelf.columns.expired,
      copy.shelf.columns.earliest,
    ]) {
      expect(within(table).getByText(copy.emptyCell.replace('{column}', column))).toBeTruthy();
    }
    expect(table.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThanOrEqual(3);
  });

  it('a person who may correct but not receive gets no Receipts view (the API would refuse it)', () => {
    renderScreen({ canReceive: false, canAdjust: true, canSettings: false });
    expect(screen.getByRole('button', { name: copy.views.shelf! })).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.views.batches! })).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.views.receipts! })).toBeNull();
  });

  it('without a way to receive there is no Receive goods button and no settings field', () => {
    renderScreen({ canReceive: false, canAdjust: false, canSettings: false });
    expect(screen.queryByRole('button', { name: copy.receive.button })).toBeNull();
    expect(screen.queryByLabelText(copy.settings.label)).toBeNull();
  });

  it('asks the API again for a filter and shows the empty text when nothing matches', async () => {
    overviewMock.mockResolvedValue({ ok: true, data: overview([]) });
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: copy.overviewFilters.low! }));
    await waitFor(() =>
      expect(overviewMock).toHaveBeenCalledWith({ q: '', filter: 'low', page: 1 }),
    );
    expect(await screen.findByText(copy.empty)).toBeTruthy();
  });

  it('says so with a retry when the first load failed', () => {
    render(
      <StockScreen
        initial={null}
        initialErrorCode={null}
        canReceive={false}
        canAdjust={false}
        canSettings={false}
      />,
    );
    expect(screen.getByText(copy.loadError)).toBeTruthy();
  });
});

describe('StockScreen batches view', () => {
  async function openBatches(canSeeCost: boolean) {
    batchesMock.mockResolvedValue({
      ok: true,
      data: {
        today: '2026-12-04',
        expiringSoonDays: 90,
        canSeeCost,
        page: 1,
        pageSize: 25,
        total: 1,
        items: [canSeeCost ? batchRow() : { ...batchRow(), costPerPackPaise: undefined }],
      },
    });
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: copy.views.batches! }));
    return screen.findByText('B-77');
  }

  it('shows batch, expiry with days left, quantity and the cost column for people who may see it', async () => {
    await openBatches(true);
    expect(screen.getByText(copy.batches.daysLeft.replace('{n}', '392'))).toBeTruthy();
    expect(screen.getByText('₹100.00')).toBeTruthy();
    expect(screen.getByText('₹150.50')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: copy.batches.columns.cost })).toBeTruthy();
  });

  it('has no cost column when the API says the person may not see cost', async () => {
    await openBatches(false);
    expect(screen.queryByRole('columnheader', { name: copy.batches.columns.cost })).toBeNull();
    expect(screen.queryByText('₹100.00')).toBeNull();
  });

  it('opens a batch with its history and corrects it with a reason and one key per attempt', async () => {
    getBatchMock.mockResolvedValue({ ok: true, data: detail() });
    adjustMock.mockResolvedValue({
      ok: true,
      data: detail({ quantityUnits: 750, breakdown: { boxes: 5, packs: 0, units: 0 } }),
    });
    await openBatches(true);
    fireEvent.click(
      screen.getByRole('button', {
        name: copy.batches.openLabel
          .replace('{batch}', 'B-77')
          .replace('{medicine}', 'Paracetamol 500 mg'),
      }),
    );
    expect(
      await screen.findByText(staffCopy.pharmacy.stock.batch.movementTypes.PURCHASE!),
    ).toBeTruthy();

    // A correction without a reason is stopped before any request.
    fireEvent.change(screen.getByLabelText(/Quantity \(single/), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: copy.batch.adjustSave }));
    expect(await screen.findByText(copy.batch.adjustNeedReason)).toBeTruthy();
    expect(adjustMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(copy.batch.adjustReason), {
      target: { value: 'Counted again' },
    });
    fireEvent.click(screen.getByRole('button', { name: copy.batch.adjustSave }));
    await waitFor(() => expect(adjustMock).toHaveBeenCalledTimes(1));
    const [id, body] = adjustMock.mock.calls[0] as [string, Record<string, unknown>];
    expect(id).toBe('b1');
    expect(body).toMatchObject({ delta: -7, reason: 'Counted again' });
    expect(typeof body.idempotencyKey).toBe('string');
    expect(await screen.findByText(copy.batch.adjustSaved)).toBeTruthy();
  });

  it('a person without adjust sees the history but no correction form', async () => {
    getBatchMock.mockResolvedValue({ ok: true, data: detail() });
    batchesMock.mockResolvedValue({
      ok: true,
      data: {
        today: '2026-12-04',
        expiringSoonDays: 90,
        canSeeCost: false,
        page: 1,
        pageSize: 25,
        total: 1,
        items: [batchRow()],
      },
    });
    renderScreen({ canAdjust: false });
    fireEvent.click(screen.getByRole('button', { name: copy.views.batches! }));
    fireEvent.click(await screen.findByRole('button', { name: /Open batch/ }));
    expect(await screen.findByText(copy.batch.historyTitle)).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.batch.adjustSave })).toBeNull();
  });
});

describe('StockScreen receive goods', () => {
  const med = {
    id: 'm1',
    code: 'PCM500',
    name: 'Paracetamol 500 mg',
    active: true,
    unit: 'TABLET',
    packUnit: 'STRIP',
    packsPerBox: 10,
    unitsPerPack: 15,
  };

  async function fillForm() {
    listSuppliersMock.mockResolvedValue({
      ok: true,
      data: {
        items: [{ id: 's1', code: 'SUP1', name: 'Acme Pharma', active: true }],
        total: 1,
        page: 1,
        pageSize: 25,
      },
    });
    listMedicinesMock.mockResolvedValue({ ok: true, data: { items: [med] } });
    previewMock.mockResolvedValue({
      ok: true,
      data: {
        today: '2026-12-04',
        totalPaise: 400000,
        lines: [
          {
            lineNo: 1,
            medicineId: 'm1',
            quantityUnits: 600,
            paidUnits: 600,
            freeUnits: 0,
            breakdown: { boxes: 4, packs: 0, units: 0 },
            expiryDate: '2027-12-31',
            lineTotalPaise: 400000,
            costPerPackPaise: 10000,
            mrpPerPackPaise: 15050,
            warnings: {
              mrpBelowCost: false,
              medicineInactive: false,
              expired: false,
              batchExists: true,
              expiryDiffersFromBatch: false,
              mrpDiffersFromBatch: false,
            },
          },
        ],
      },
    });
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: copy.receive.button }));
    fireEvent.change(await screen.findByLabelText(copy.receive.supplierSearch), {
      target: { value: 'acme' },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Acme Pharma/ }));
    fireEvent.change(screen.getByLabelText(copy.receive.invoice), { target: { value: 'INV-9' } });
    fireEvent.change(screen.getByLabelText(new RegExp(copy.receive.medicineSearch)), {
      target: { value: 'para' },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Paracetamol 500 mg/ }));
    fireEvent.change(screen.getByLabelText(copy.receive.batch), { target: { value: 'B-77' } });
    fireEvent.change(screen.getByLabelText(copy.receive.expiry), { target: { value: '12/2027' } });
    fireEvent.change(screen.getByLabelText(copy.receive.quantity), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/^Price per/), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText(copy.receive.mrp), { target: { value: '150.50' } });
  }

  it('shows the API preview (total, stock added, warning) and sends one keyed receipt', async () => {
    saveReceiptMock.mockResolvedValue({
      ok: true,
      data: { supplierInvoiceNo: 'INV-9', totalPaise: 400000, replay: false },
    });
    overviewMock.mockResolvedValue({ ok: true, data: overview([shelfRow()]) });
    await fillForm();
    expect(await screen.findByText(`${copy.receive.total}: ₹4,000.00`)).toBeTruthy();
    expect(screen.getByText(copy.receive.warnings.batchExists!)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: copy.receive.save }));
    await waitFor(() => expect(saveReceiptMock).toHaveBeenCalledTimes(1));
    const body = saveReceiptMock.mock.calls[0]![0] as Record<string, unknown>;
    expect(body).toMatchObject({
      supplierId: 's1',
      supplierInvoiceNo: 'INV-9',
      lines: [
        {
          medicineId: 'm1',
          batchNumber: 'B-77',
          expiry: '12/2027',
          enteredUnit: 'PACK',
          enteredQuantity: 4,
          freeQuantity: 0,
          enteredPricePaise: 100000,
          mrpPerPackPaise: 15050,
        },
      ],
    });
    expect(typeof body.idempotencyKey).toBe('string');
    expect(
      await screen.findByText(
        copy.receive.saved.replace('{invoice}', 'INV-9').replace('{total}', '₹4,000.00'),
      ),
    ).toBeTruthy();
  });

  it('an error from the API is shown in words with the item number and the form stays open', async () => {
    saveReceiptMock.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'PHARMACY_CONFLICT',
      reason: 'DUPLICATE_INVOICE',
    });
    await fillForm();
    await screen.findByText(`${copy.receive.total}: ₹4,000.00`);
    fireEvent.click(screen.getByRole('button', { name: copy.receive.save }));
    expect(await screen.findByText(copy.errors.conflicts.DUPLICATE_INVOICE!)).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.receive.save })).toBeTruthy();
  });

  it('refuses to save without a supplier, before any request', async () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: copy.receive.button }));
    fireEvent.click(await screen.findByRole('button', { name: copy.receive.save }));
    expect(await screen.findByText(copy.receive.needSupplier)).toBeTruthy();
    expect(saveReceiptMock).not.toHaveBeenCalled();
  });
});

describe('StockScreen expiring-soon days', () => {
  it('saves a valid number and refuses a bad one without asking the API', async () => {
    settingsMock.mockResolvedValue({
      ok: true,
      data: { expiringSoonDays: 60, defaultDays: 90, minDays: 1, maxDays: 730 },
    });
    renderScreen();
    const field = screen.getByLabelText(copy.settings.label);
    fireEvent.change(field, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: copy.settings.save }));
    expect(
      await screen.findByText(copy.settings.invalid.replace('{min}', '1').replace('{max}', '730')),
    ).toBeTruthy();
    expect(settingsMock).not.toHaveBeenCalled();

    overviewMock.mockResolvedValue({ ok: true, data: overview([shelfRow()]) });
    fireEvent.change(field, { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: copy.settings.save }));
    await waitFor(() => expect(settingsMock).toHaveBeenCalledWith(60));
    expect(await screen.findByText(copy.settings.saved)).toBeTruthy();
  });

  it('the save button waits while it saves: a second press sends nothing more', async () => {
    let finish: (v: unknown) => void = () => undefined;
    settingsMock.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    overviewMock.mockResolvedValue({ ok: true, data: overview([shelfRow()]) });
    renderScreen();
    fireEvent.change(screen.getByLabelText(copy.settings.label), { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: copy.settings.save }));
    const busy = await screen.findByRole('button', { name: copy.settings.saving });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(busy);
    expect(settingsMock).toHaveBeenCalledTimes(1);
    finish({ ok: true, data: { expiringSoonDays: 45, defaultDays: 90, minDays: 1, maxDays: 730 } });
    expect(await screen.findByText(copy.settings.saved)).toBeTruthy();
  });
});
