/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { staffCopy } from '@/config/staff-copy';
import type { SaleView } from '@/lib/pharmacy/bills-types';
import { ReturnScreen } from './return-screen';

const getMock = jest.fn();
const sendMock = jest.fn();
jest.mock('@/lib/pharmacy/billing-api', () => ({
  billingGet: (...a: unknown[]) => getMock(...a),
  billingSend: (...a: unknown[]) => sendMock(...a),
  newAttemptKey: (p: string) => `${p}-key`,
}));

const copy = staffCopy.pharmacy.billing.returns.page;
const line = (over: Record<string, unknown> = {}) => ({
  lineNo: 1,
  medicineId: 'm1',
  medicineName: 'Losartan 50 mg Tablet',
  manufacturer: null,
  hsnCode: null,
  schedule: 'NONE',
  batchId: 'b1',
  batchNumber: 'LOS2612A',
  expiryDate: '2031-12-31',
  unit: 'STRIP',
  quantity: 1,
  quantityUnits: 10,
  returnedUnits: 0,
  priceChanged: false,
  originalUnitPricePaise: null,
  enteredUnitPricePaise: null,
  priceChangeReason: null,
  amountPaise: 10000,
  discountPaise: 0,
  discountReason: null,
  gstRateBp: 500,
  ratePaise: 9524,
  unitRatePaise: 9524,
  gstPaise: 476,
  lineTotalPaise: 10000,
  ...over,
});
const bill = (lines = [line()], duePaise = 0) =>
  ({
    id: 's1',
    saleNumber: 'PB/2026-27/00001',
    saleKind: 'SALE',
    departmentName: null,
    createdAt: '2026-12-08T04:00:00.000Z',
    billedByName: null,
    customerId: null,
    customerName: null,
    customerPhone: null,
    doctorName: null,
    mrpTotalPaise: 10000,
    discountPaise: 0,
    taxablePaise: 9524,
    gstPaise: 476,
    roundOffPaise: 0,
    totalPaise: 10000,
    paidPaise: 10000,
    refundedPaise: 0,
    reversedPaise: 0,
    duePaise,
    paymentStatus: 'PAID',
    lines,
    payments: [],
  }) as unknown as SaleView;

beforeEach(() => {
  getMock.mockReset();
  sendMock.mockReset();
  getMock.mockResolvedValue({
    ok: true,
    data: { items: [{ id: 'cash', code: 'CASH', name: 'Cash', requiresReference: false }] },
  });
});

function fillAndContinue() {
  fireEvent.change(screen.getByTestId('pb-return-qty'), { target: { value: '1' } });
  fireEvent.change(screen.getByTestId('pb-return-reason'), {
    target: { value: 'Changed medicine' },
  });
  fireEvent.click(screen.getByTestId('pb-return-continue'));
}

describe('ReturnScreen', () => {
  it('asks for a reason and a quantity before it calls the API', () => {
    render(<ReturnScreen bill={bill()} earlier={[]} />);
    fireEvent.click(screen.getByTestId('pb-return-continue'));
    expect(screen.getByTestId('pb-return-error').textContent).toContain(copy.noLines);
    fireEvent.change(screen.getByTestId('pb-return-qty'), { target: { value: '1' } });
    fireEvent.click(screen.getByTestId('pb-return-continue'));
    expect(screen.getByTestId('pb-return-error').textContent).toContain(copy.needReason);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('shows the refund the API asks for, then sends exactly that amount', async () => {
    sendMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      code: 'PHARMACY_INVALID',
      reason: 'REFUND_MISMATCH',
      field: 'refunds',
      refundPaise: 10000,
    });
    render(<ReturnScreen bill={bill()} earlier={[]} />);
    fillAndContinue();
    expect((await screen.findByTestId('pb-refund-due')).textContent).toContain('100.00');
    expect(sendMock.mock.calls[0]![2]).toMatchObject({
      reason: 'Changed medicine',
      lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1, disposition: 'RESTOCK' }],
      refunds: [],
    });
    sendMock.mockResolvedValueOnce({
      ok: true,
      data: {
        id: 'r1',
        creditNoteNumber: 'CN/2026-27/00001',
        totalPaise: 10000,
        refundPaise: 10000,
        dueReductionPaise: 0,
      },
    });
    fireEvent.change(await screen.findByTestId('pb-refund-CASH'), { target: { value: '100' } });
    fireEvent.click(screen.getByTestId('pb-return-make'));
    await waitFor(() => expect(sendMock).toHaveBeenCalledTimes(2));
    expect(sendMock.mock.calls[1]![2].refunds).toEqual([
      { paymentModeId: 'cash', amountPaise: 10000, referenceNo: null },
    ]);
    expect((await screen.findByTestId('pb-return-number')).textContent).toContain(
      'CN/2026-27/00001',
    );
  });

  it('a bill that is not fully paid says a return lowers what is owed first', () => {
    render(<ReturnScreen bill={bill([line()], 5000)} earlier={[]} />);
    expect(document.body.textContent).toContain(copy.creditBill);
  });

  it('an expired batch is written off by itself and offers no choice', () => {
    render(<ReturnScreen bill={bill([line({ expiryDate: '2020-01-31' })])} earlier={[]} />);
    expect(screen.getByText(copy.expiredAuto)).toBeTruthy();
    expect(screen.queryByText(copy.damaged)).toBeNull();
  });

  it('everything already returned: nothing to choose', () => {
    render(<ReturnScreen bill={bill([line({ returnedUnits: 10 })])} earlier={[]} />);
    expect(screen.getByText(copy.nothingLeft)).toBeTruthy();
    expect(screen.queryByTestId('pb-return-qty')).toBeNull();
  });
});
