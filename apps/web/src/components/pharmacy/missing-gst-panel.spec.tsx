/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { staffCopy } from '@/config/staff-copy';
import { MissingGstPanel } from './missing-gst-panel';
import { StockAlertsPanel } from './stock-alerts-panel';

const getMock = jest.fn();
const sendMock = jest.fn();
jest.mock('@/lib/pharmacy/billing-api', () => ({
  billingGet: (...args: unknown[]) => getMock(...args),
  billingSend: (...args: unknown[]) => sendMock(...args),
}));

const lists = staffCopy.pharmacy.billing.lists;
const page = (items: unknown[]) => ({
  ok: true,
  data: { page: 1, pageSize: 25, total: items.length, items, soonDays: 90 },
});

beforeEach(() => {
  getMock.mockReset();
  sendMock.mockReset();
});

describe('MissingGstPanel', () => {
  const rows = [
    { id: 'm1', code: 'A1', name: 'Amoxicillin', hsnCode: null },
    { id: 'm2', code: 'B2', name: 'Betadine', hsnCode: '3004' },
  ];

  it('hides itself when every medicine has a rate', async () => {
    getMock.mockResolvedValue(page([]));
    const { container } = render(<MissingGstPanel canWrite />);
    await waitFor(() => expect(getMock).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(''));
  });

  it('sets one GST rate for the ticked medicines as basis points', async () => {
    getMock.mockResolvedValue(page(rows));
    sendMock.mockResolvedValue({ ok: true, data: { updated: 2 } });
    render(<MissingGstPanel canWrite />);
    await screen.findByText('Amoxicillin');
    fireEvent.click(screen.getByLabelText(lists.missingGst.selectPage));
    fireEvent.click(
      screen.getByRole('button', { name: lists.missingGst.setFor.replace('{n}', '2') }),
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(lists.missingGst.percentLabel), {
      target: { value: '12' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: lists.missingGst.apply }));
    await waitFor(() =>
      expect(sendMock).toHaveBeenCalledWith('PATCH', 'medicines-gst/bulk', {
        medicineIds: ['m1', 'm2'],
        gstRateBp: 1200,
      }),
    );
    expect(await screen.findByText(lists.missingGst.done.replace('{n}', '2'))).toBeTruthy();
  });

  it('is the target of the Set GST links (the anchor of the box), and says one medicine in the singular', async () => {
    getMock.mockResolvedValue(page([rows[0]!]));
    sendMock.mockResolvedValue({ ok: true, data: { updated: 1 } });
    const { container } = render(<MissingGstPanel canWrite />);
    await screen.findByText('Amoxicillin');
    expect(container.querySelector('#missing-gst')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(lists.missingGst.selectPage));
    fireEvent.click(
      screen.getByRole('button', { name: lists.missingGst.setFor.replace('{n}', '1') }),
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(lists.missingGst.percentLabel), {
      target: { value: '5' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: lists.missingGst.apply }));
    expect(await screen.findByText('GST set for 1 medicine.')).toBeTruthy();
  });

  it('refuses a rate above 100 without calling the API', async () => {
    getMock.mockResolvedValue(page(rows));
    render(<MissingGstPanel canWrite />);
    fireEvent.click(
      await screen.findByLabelText(lists.missingGst.selectRow.replace('{name}', 'Betadine')),
    );
    fireEvent.click(
      screen.getByRole('button', { name: lists.missingGst.setFor.replace('{n}', '1') }),
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(lists.missingGst.percentLabel), {
      target: { value: '150' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: lists.missingGst.apply }));
    expect(sendMock).not.toHaveBeenCalled();
    expect(
      await within(dialog).findByText(
        staffCopy.pharmacy.billing.errors.reasons.GST_INVALID as string,
      ),
    ).toBeTruthy();
  });

  it('shows no tick boxes to a person who cannot write', async () => {
    getMock.mockResolvedValue(page(rows));
    render(<MissingGstPanel canWrite={false} />);
    await screen.findByText('Amoxicillin');
    expect(screen.queryByLabelText(lists.missingGst.selectPage)).toBeNull();
  });
});

describe('StockAlertsPanel', () => {
  it('lists low stock and expiring batches, expired ones marked', async () => {
    getMock.mockImplementation((path: string) =>
      Promise.resolve(
        path === 'alerts/low-stock'
          ? page([
              { id: 'm1', code: 'A1', name: 'Amoxicillin', reorderLevel: 50, sellableUnits: 0 },
            ])
          : page([
              {
                batchId: 'b1',
                medicineId: 'm1',
                code: 'A1',
                name: 'Amoxicillin',
                batchNumber: 'LOT9',
                expiryDate: '2026-11-01',
                quantityOnHand: 12,
                daysLeft: -3,
              },
            ]),
      ),
    );
    render(<StockAlertsPanel />);
    expect(await screen.findByText('LOT9')).toBeTruthy();
    expect(screen.getByText(lists.near.expired)).toBeTruthy();
    expect(screen.getByTestId('pb-low-list').textContent).toContain('Amoxicillin');
  });

  it('says so when nothing is low or expiring', async () => {
    getMock.mockResolvedValue(page([]));
    render(<StockAlertsPanel />);
    expect(await screen.findByText(lists.low.empty)).toBeTruthy();
    expect(screen.getByText(lists.near.empty)).toBeTruthy();
  });
});
