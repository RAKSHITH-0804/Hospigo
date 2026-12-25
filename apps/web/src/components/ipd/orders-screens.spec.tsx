import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AddChargeDialog } from '@/components/ipd/money-dialogs';
import { OrderDialog, OrdersSection } from '@/components/ipd/orders-section';
import { TestsBillPanel } from '@/components/opd/tests-bill-panel';
import { NOTIFICATION_SOURCES } from '@/config/notifications';
import { staffCopy } from '@/config/staff-copy';
import type { AccountView, IpdOrderRow, OrderItem, OrdersView } from '@/lib/ipd/types';
import { isAllowedIpdCall } from '@/lib/ipd/routes';
import { fill } from '@/lib/opd/clinical-format';
import { banner } from '@/test/form-errors';

const get = jest.fn();
const send = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  ipdGet: (...a: unknown[]) => get(...a),
  ipdSend: (...a: unknown[]) => send(...a),
}));

const copy = staffCopy.ipd.orders;

const row = (id: string, extra: Partial<IpdOrderRow> = {}): IpdOrderRow => ({
  id,
  chargeItemId: `item-${id}`,
  name: 'X-ray chest',
  group: 'SCAN',
  orderedAt: '2026-11-24T05:00:00.000Z',
  orderedBy: 'Kavitha Nayak',
  doctorName: 'Dr. Prakash Rao',
  note: null,
  emergency: false,
  status: 'WAITING',
  done: null,
  cancelled: null,
  canMarkDone: false,
  canCancel: false,
  canAskCancel: false,
  doneScanNoCancel: false,
  cancelRequest: null,
  hasReport: false,
  reportOpened: false,
  ...extra,
});

const view: OrdersView = {
  open: true,
  canRaise: true,
  doctors: [{ id: 'doc-1', name: 'Dr. Prakash Rao', department: null }],
  consultantId: 'doc-1',
  myDoctorId: null,
  orders: [
    row('ord-1', { canCancel: true }),
    row('ord-2', { name: 'Blood count', group: 'LAB', canMarkDone: true }),
    row('ord-3', { status: 'REPORT_READY', hasReport: true }),
  ],
  waitingOpd: [
    { orderId: 'opd-1', name: 'Lipid profile', group: 'LAB', orderedAt: '2026-11-23T05:00:00Z' },
  ],
};

const items: OrderItem[] = [
  {
    id: 'item-xray',
    code: 'XR1',
    name: 'X-ray chest',
    group: 'SCAN',
    alreadyOrdered: true,
    inTally: false,
    paidScanBill: null,
    partRefundedScanBill: null,
    paidTestBill: null,
    waitingOpd: false,
  },
  {
    id: 'item-cbc',
    code: 'CBC',
    name: 'Blood count',
    group: 'LAB',
    alreadyOrdered: false,
    inTally: false,
    paidScanBill: null,
    partRefundedScanBill: null,
    paidTestBill: null,
    waitingOpd: false,
  },
];

beforeEach(() => {
  get.mockReset().mockImplementation((path: string) =>
    Promise.resolve({
      ok: true,
      data: path.endsWith('order-items') ? { items } : view,
    }),
  );
  send.mockReset().mockResolvedValue({ ok: true, data: { ids: ['x'] } });
});

function pick(label: string, typed: string, option: RegExp) {
  const box = screen.getByRole('combobox', { name: label });
  fireEvent.click(box);
  fireEvent.change(box, { target: { value: typed } });
  fireEvent.click(screen.getByRole('option', { name: option }));
}

async function openOrder() {
  const onDone = jest.fn();
  render(<OrderDialog admissionId="adm-12345" onClose={jest.fn()} onDone={onDone} />);
  // the treating doctor is preselected once the lists are read
  await waitFor(() =>
    expect((screen.getByRole('combobox', { name: copy.doctor }) as HTMLInputElement).value).toBe(
      'Dr. Prakash Rao',
    ),
  );
  return onDone;
}
const orderButton = () => screen.getByRole('button', { name: copy.save });
const note = () => screen.getByRole('textbox', { name: copy.note });

describe('the Order window', () => {
  it('shows no amount when the API sends none, and needs an item and the written note', async () => {
    await openOrder();
    fireEvent.click(orderButton());
    expect(document.body.textContent).toContain(copy.needItem);
    expect(send).not.toHaveBeenCalled();
    pick(copy.what, 'blood', /Blood count/);
    expect(document.body.textContent).not.toContain('₹');
    fireEvent.click(orderButton());
    expect(document.body.textContent).toContain(copy.noteLine);
    expect(send).not.toHaveBeenCalled();
  });

  it('orders several at once with a warning, and asks again only for a refusal that may be', async () => {
    send
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        code: 'IPD_CONFLICT',
        reason: 'ALREADY_ORDERED',
      })
      .mockResolvedValue({ ok: true, data: { ids: ['a', 'b'] } });
    const onDone = await openOrder();
    pick(copy.what, 'chest', /X-ray chest/);
    pick(copy.what, 'blood', /Blood count/);
    expect(document.body.textContent).toContain(fill(copy.warnOrdered, { name: 'X-ray chest' }));
    fireEvent.change(note(), { target: { value: 'Ward round' } });
    fireEvent.click(orderButton());
    const anyway = await screen.findByRole('button', { name: copy.anyway });
    expect(send.mock.calls[0]).toEqual([
      'POST',
      'admissions/adm-12345/orders',
      expect.objectContaining({
        items: ['item-xray', 'item-cbc'],
        doctorId: 'doc-1',
        note: 'Ward round',
        emergency: false,
      }),
    ]);
    expect(send.mock.calls[0]![2]).not.toHaveProperty('confirm');
    fireEvent.click(anyway);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(send.mock.calls[1]![2]).toMatchObject({
      confirm: true,
      idempotencyKey: (send.mock.calls[0]![2] as { idempotencyKey: string }).idempotencyKey,
    });
  });

  it('offers no "order anyway" for a scan paid at the counter', async () => {
    send.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'IPD_CONFLICT',
      reason: 'SCAN_PAID_AT_COUNTER',
    });
    await openOrder();
    pick(copy.what, 'chest', /X-ray chest/);
    fireEvent.change(note(), { target: { value: 'Ward round' } });
    fireEvent.click(orderButton());
    await waitFor(() =>
      expect(banner()).toContain(staffCopy.ipd.errors.conflicts.SCAN_PAID_AT_COUNTER!),
    );
    expect(screen.queryByRole('button', { name: copy.anyway })).toBeNull();
  });
});

describe('the Orders tab', () => {
  async function show() {
    const onChanged = jest.fn();
    render(
      <OrdersSection
        admissionId="adm-12345"
        version={0}
        onOrder={jest.fn()}
        onChanged={onChanged}
      />,
    );
    await screen.findByRole('table', { name: copy.title });
    return onChanged;
  }

  it('lists the orders with the actions the API allows, and the report from the admission', async () => {
    await show();
    expect(screen.getAllByRole('button', { name: copy.cancel })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: copy.markDone })).toHaveLength(1);
    expect(screen.queryByText(copy.colAmount)).toBeNull();
    const report = screen.getByRole('link', { name: copy.openReport });
    expect(report.getAttribute('href')).toBe(
      '/api/staff/ipd/admissions/adm-12345/orders/ord-3/report',
    );
    expect(screen.getByText(copy.newReport)).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.move })).toBeTruthy();
  });

  it('cancels with a reason only, and marks a test done after asking', async () => {
    const onChanged = await show();
    fireEvent.click(screen.getByRole('button', { name: copy.cancel }));
    const dialog = screen.getByRole('dialog', { name: copy.cancelTitle });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.cancelConfirm }));
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByRole('textbox', { name: copy.reason }), {
      target: { value: 'Not needed' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.cancelConfirm }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(send).toHaveBeenCalledWith('POST', 'orders/ord-1/cancellation', {
      reason: 'Not needed',
    });

    fireEvent.click(screen.getByRole('button', { name: copy.markDone }));
    fireEvent.click(screen.getByRole('button', { name: copy.doneConfirm }));
    await waitFor(() => expect(send).toHaveBeenCalledWith('POST', 'orders/ord-2/done'));
  });

  it('offers who only orders "Ask to cancel", and sends the reason with one key', async () => {
    get.mockResolvedValue({
      ok: true,
      data: { ...view, orders: [row('ord-1', { canAskCancel: true })] },
    });
    const onChanged = await show();
    expect(screen.queryByRole('button', { name: copy.cancel })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: copy.ask }));
    const dialog = screen.getByRole('dialog', { name: copy.askTitle });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.askSubmit }));
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByRole('textbox', { name: copy.reason }), {
      target: { value: 'Wrong patient' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.askSubmit }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(send).toHaveBeenCalledWith('POST', 'orders/ord-1/cancellation-requests', {
      reason: 'Wrong patient',
      idempotencyKey: expect.any(String),
    });
  });

  it('shows a waiting or declined request, and says a done scan takes a discount instead', async () => {
    const asked = {
      reason: 'Wrong patient',
      by: 'Kavitha Nayak',
      at: '2026-11-24T05:00:00Z',
      decidedBy: null,
      decidedAt: null,
      note: null,
    };
    get.mockResolvedValue({
      ok: true,
      data: {
        ...view,
        orders: [
          row('ord-1', { cancelRequest: { ...asked, status: 'REQUESTED' } }),
          row('ord-2', {
            canAskCancel: true,
            cancelRequest: {
              ...asked,
              status: 'DECLINED',
              decidedBy: 'Asha Rao',
              note: 'It is needed',
            },
          }),
          row('ord-3', { status: 'DONE', doneScanNoCancel: true }),
        ],
      },
    });
    await show();
    expect(
      screen.getByText(fill(copy.askedBy, { name: 'Kavitha Nayak', reason: 'Wrong patient' })),
    ).toBeTruthy();
    expect(
      screen.getByText(fill(copy.askDeclined, { name: 'Asha Rao', note: 'It is needed' })),
    ).toBeTruthy();
    expect(screen.getAllByText(copy.doneScan)).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: copy.ask })).toHaveLength(1);
  });

  it('forwards only the listed order calls through the web server', () => {
    expect(
      isAllowedIpdCall('POST', ['orders', 'ord-12345', 'cancellation-requests']),
    ).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['admissions', 'adm-12345', 'orders'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['orders', 'ord-12345', 'cancellation'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['scans', 'study-12345', 'not-done'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['orders', 'ord-12345', 'delete'])).toBeNull();
    expect(
      isAllowedIpdCall('GET', ['admissions', 'adm-12345', 'orders', 'ord-1', 'report']),
    ).toBeNull();
  });
});

it('says when an added charge repeats an order', async () => {
  render(
    <AddChargeDialog
      admissionId="adm-12345"
      account={{ today: '2026-11-24', admittedOn: '2026-11-22' } as AccountView}
      onClose={jest.fn()}
      onDone={jest.fn()}
    />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: staffCopy.ipd.money.description }), {
    target: { value: 'Chest film' },
  });
  expect(await screen.findByText(fill(copy.warnAddCharge, { name: 'X-ray chest' }))).toBeTruthy();
});

it('bills an admitted patient at the counter only after the tick', () => {
  const submitBill = jest.fn().mockReturnValue(new Promise(() => undefined));
  render(
    <TestsBillPanel
      visit={{
        visitId: 'visit-1',
        visitStatus: 'COMPLETED',
        token: null,
        patient: { id: 'p-1', uhid: 'UH1', name: 'Ramesh Kumar' },
        doctor: null,
        inpatient: { admissionId: 'adm-12345', ipNumber: 'IP-7' },
        orders: [
          {
            id: 'o-1',
            chargeItemId: 'i-1',
            code: 'CBC',
            name: 'Blood count',
            pricePaise: 0,
            orderedAt: '2026-11-24T05:00:00.000Z',
          },
        ],
        totalPaise: 0,
      }}
      paymentModes={{ items: [], defaultCode: 'CASH', maxLines: 1 }}
      onBilled={jest.fn()}
      onReload={jest.fn()}
      onClose={jest.fn()}
      submitBill={submitBill}
    />,
  );
  expect(document.body.textContent).toContain(
    fill(staffCopy.investigations.admitted.line, { ip: 'IP-7' }),
  );
  const pay = screen.getByRole('button', { name: staffCopy.opd.tests.reception.createFree });
  expect(pay).toHaveProperty('disabled', true);
  fireEvent.click(
    screen.getByRole('checkbox', { name: staffCopy.investigations.admitted.confirm }),
  );
  fireEvent.click(pay);
  expect(submitBill).toHaveBeenCalledWith(
    'visit-1',
    expect.objectContaining({ confirmAdmitted: true }),
  );
});

it('asks a second yes before billing what is already charged to the admission', () => {
  const submitBill = jest.fn().mockReturnValue(new Promise(() => undefined));
  render(
    <TestsBillPanel
      visit={{
        visitId: 'visit-1',
        visitStatus: 'COMPLETED',
        token: null,
        patient: { id: 'p-1', uhid: 'UH1', name: 'Ramesh Kumar' },
        doctor: null,
        inpatient: { admissionId: 'adm-12345', ipNumber: 'IP-7' },
        orders: [
          {
            id: 'o-1',
            chargeItemId: 'i-1',
            code: 'CBC',
            name: 'Blood count',
            pricePaise: 0,
            orderedAt: '2026-11-24T05:00:00.000Z',
            onAdmission: true,
          },
        ],
        totalPaise: 0,
      }}
      paymentModes={{ items: [], defaultCode: 'CASH', maxLines: 1 }}
      onBilled={jest.fn()}
      onReload={jest.fn()}
      onClose={jest.fn()}
      submitBill={submitBill}
    />,
  );
  const words = staffCopy.investigations.admitted;
  expect(document.body.textContent).toContain(fill(words.charged, { names: 'Blood count' }));
  const pay = screen.getByRole('button', { name: staffCopy.opd.tests.reception.createFree });
  fireEvent.click(screen.getByRole('checkbox', { name: words.confirm }));
  expect(pay).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('checkbox', { name: words.again }));
  fireEvent.click(pay);
  expect(submitBill).toHaveBeenCalledWith(
    'visit-1',
    expect.objectContaining({ confirmAdmitted: true, confirmOrdered: true }),
  );
});

it("counts a doctor's inpatient reports apart, and leads to the files", () => {
  const answer = {
    count: 3,
    visits: [{ visitId: 'v', reports: 3 }],
    admissions: [{ admissionId: 'a', ipNumber: 'IP-1', reports: 2 }],
  };
  const of = (id: string) => NOTIFICATION_SOURCES.find((s) => s.id === id)!;
  expect(of('scanReports').readCount(answer)).toBe(1);
  expect(of('ipdScanReports').readCount(answer)).toBe(2);
  expect(of('ipdScanReports').href).toBe('/app/ipd/reports');
  expect(of('ipdScanReports').readCount({ count: 1 })).toBeNull();
});
