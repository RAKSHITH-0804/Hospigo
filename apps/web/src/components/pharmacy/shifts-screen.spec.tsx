/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { staffCopy } from '@/config/staff-copy';
import type { ShiftView } from '@/lib/pharmacy/shifts-types';
import { DepartmentScreen } from './department-screen';
import { ShiftsScreen } from './shifts-screen';

const getMock = jest.fn();
const sendMock = jest.fn();
jest.mock('@/lib/pharmacy/billing-api', () => ({
  billingGet: (...a: unknown[]) => getMock(...a),
  billingSend: (...a: unknown[]) => sendMock(...a),
}));

const copy = staffCopy.pharmacy.billing.shifts;
const open: ShiftView = {
  id: 'sh1',
  counterName: 'Front Counter',
  userName: 'Priya Sharma',
  status: 'OPEN',
  openingFloatPaise: 50000,
  openedAt: '2026-12-08T04:00:00.000Z',
  billCount: 2,
  billedPaise: 20000,
  collectedPaise: 20000,
  expectedNow: [{ paymentModeId: 'cash', modeName: 'Cash', expectedPaise: 70000 }],
};
const emptyList = { page: 1, pageSize: 25, total: 0, items: [] };

beforeEach(() => {
  getMock.mockReset();
  sendMock.mockReset();
  getMock.mockImplementation((path: string) =>
    Promise.resolve(
      path === 'shifts'
        ? { ok: true, data: emptyList }
        : path.startsWith('shifts/')
          ? { ok: true, data: open }
          : { ok: true, data: { items: [] } },
    ),
  );
});

function render_() {
  return render(
    <ShiftsScreen
      initialMine={open}
      initialList={emptyList}
      counters={[]}
      canUse
      canReview={false}
    />,
  );
}

describe('ShiftsScreen', () => {
  it('shows the open shift, what the drawer should hold and no way to close another person’s shift', () => {
    render_();
    expect(screen.getByTestId('pb-my-shift').textContent).toContain('Front Counter');
    expect(screen.getByTestId('pb-shift-expected').textContent).toContain('700.00');
    expect(screen.queryByTestId('pb-shift-close-other')).toBeNull();
  });

  it('needs the count of every mode and a reason for a difference, then sends the counts in paise', async () => {
    sendMock.mockResolvedValue({ ok: true, data: { ...open, status: 'CLOSED' } });
    render_();
    fireEvent.click(screen.getByTestId('pb-shift-close-mine'));
    const count = await screen.findByTestId('pb-count-Cash');
    fireEvent.click(screen.getByTestId('pb-shift-close-confirm'));
    expect(screen.getByTestId('pb-shift-close-error').textContent).toContain(copy.close.missing);
    fireEvent.change(count, { target: { value: '690' } });
    fireEvent.click(screen.getByTestId('pb-shift-close-confirm'));
    expect(screen.getByTestId('pb-shift-close-error').textContent).toContain(
      copy.close.reasonNeeded,
    );
    fireEvent.change(screen.getByTestId('pb-shift-reason'), {
      target: { value: 'Short change given' },
    });
    fireEvent.click(screen.getByTestId('pb-shift-close-confirm'));
    await waitFor(() => expect(sendMock).toHaveBeenCalled());
    expect(sendMock.mock.calls[0]).toEqual([
      'POST',
      'shifts/sh1/close',
      {
        counts: [{ paymentModeId: 'cash', countedPaise: 69000 }],
        differenceReason: 'Short change given',
      },
    ]);
  });

  it('a count that matches needs no reason', async () => {
    sendMock.mockResolvedValue({ ok: true, data: open });
    render_();
    fireEvent.click(screen.getByTestId('pb-shift-close-mine'));
    fireEvent.change(await screen.findByTestId('pb-count-Cash'), { target: { value: '700' } });
    expect(screen.queryByTestId('pb-shift-reason')).toBeNull();
    fireEvent.click(screen.getByTestId('pb-shift-close-confirm'));
    await waitFor(() => expect(sendMock).toHaveBeenCalled());
    expect(sendMock.mock.calls[0]![2]).toEqual({
      counts: [{ paymentModeId: 'cash', countedPaise: 70000 }],
    });
  });
});

describe('DepartmentScreen', () => {
  it('lists each department with its bills, units, total and medicines', () => {
    render(
      <DepartmentScreen
        initial={{
          departments: [
            {
              department: 'Operation Theatre',
              bills: 2,
              units: 14,
              totalPaise: 8000,
              medicines: [
                { medicineId: 'm1', medicineName: 'Doxycycline 100 mg Capsule', units: 14 },
              ],
            },
          ],
        }}
      />,
    );
    const card = screen.getByTestId('pb-department-card');
    expect(card.textContent).toContain('Operation Theatre');
    expect(card.textContent).toContain('80.00');
    expect(card.textContent).toContain('Doxycycline 100 mg Capsule: 14');
  });
});
