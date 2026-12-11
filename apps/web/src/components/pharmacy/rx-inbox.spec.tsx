import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RxInbox } from '@/components/pharmacy/rx-inbox';
import { staffCopy } from '@/config/staff-copy';
import type { RxDetail, RxList, RxRow } from '@/lib/pharmacy/rx-types';

const listMock = jest.fn();
const getMock = jest.fn();
const markMock = jest.fn();
const logMock = jest.fn();
const daysMock = jest.fn();
jest.mock('@/lib/pharmacy/rx-client', () => ({
  listPrescriptions: (...a: unknown[]) => listMock(...a),
  getPrescription: (...a: unknown[]) => getMock(...a),
  markLine: (...a: unknown[]) => markMock(...a),
  listViewLog: (...a: unknown[]) => logMock(...a),
  saveValidDays: (...a: unknown[]) => daysMock(...a),
}));

const copy = staffCopy.pharmacy.rx;
const row = (over: Partial<RxRow> = {}): RxRow => ({
  consultationId: 'c1',
  visitId: 'v1',
  status: 'OPEN',
  expiresInDays: 3,
  completedAt: '2026-12-05T06:30:00.000Z',
  lineCount: 2,
  pendingCount: 2,
  token: 'T12',
  tokenIsToday: true,
  patient: { id: 'p1', name: 'Asha Rao', uhid: 'UH100', phoneMasked: '••••••3210' },
  doctorName: 'A. Rao',
  ...over,
});
const list = (items: RxRow[], over: Partial<RxList> = {}): { ok: true; data: RxList } => ({
  ok: true,
  data: {
    today: '2026-12-05',
    validDays: 3,
    page: 1,
    pageSize: 25,
    total: items.length,
    items,
    ...over,
  },
});
const detail = (over: Partial<RxDetail> = {}): { ok: true; data: RxDetail } => ({
  ok: true,
  data: {
    consultationId: 'c1',
    visitId: 'v1',
    status: 'OPEN',
    expiresInDays: 3,
    validDays: 3,
    completedAt: '2026-12-05T06:30:00.000Z',
    token: 'T12',
    doctorName: 'A. Rao',
    advice: null,
    patient: { id: 'p1', name: 'Asha Rao', uhid: 'UH100', gender: null, phone: '9876543210' },
    lines: [
      {
        id: 'l1',
        lineNo: 1,
        medicineId: 'm-pcm',
        medicineName: 'Paracetamol',
        isUnlisted: false,
        dose: '1 tablet',
        frequency: '3 times a day',
        duration: '5 days',
        instructions: null,
        prescribedUnits: null,
        state: 'PENDING',
        status: 'PENDING',
      },
      {
        id: 'l2',
        lineNo: 2,
        medicineId: null,
        medicineName: 'Cough syrup',
        isUnlisted: true,
        dose: '5 ml',
        frequency: 'twice a day',
        duration: '3 days',
        instructions: 'after food',
        prescribedUnits: null,
        state: 'PENDING',
        status: 'PENDING',
      },
    ],
    ...over,
  },
});

beforeEach(() => {
  [listMock, getMock, markMock, logMock, daysMock].forEach((m) => m.mockReset());
  listMock.mockResolvedValue(list([row()]));
});

describe('RxInbox', () => {
  it('shows a card with the masked phone, the token and the days left', async () => {
    render(<RxInbox canMark canPrint canLog={false} canSettings={false} />);
    expect(await screen.findByText('Asha Rao')).toBeTruthy();
    expect(screen.getByText(/••••••3210/)).toBeTruthy();
    expect(screen.getByText(/Token T12/)).toBeTruthy();
    expect(screen.getByText(copy.expires.days.replace('{n}', '3'))).toBeTruthy();
    expect(
      screen.getByText(copy.card.lines.replace('{pending}', '2').replace('{total}', '2')),
    ).toBeTruthy();
  });

  it('says Expires today and Expires tomorrow', async () => {
    listMock.mockResolvedValue(
      list([
        row({
          consultationId: 'a',
          expiresInDays: 0,
          patient: { id: 'a', name: 'Today Person', uhid: 'U1', phoneMasked: null },
        }),
        row({
          consultationId: 'b',
          expiresInDays: 1,
          patient: { id: 'b', name: 'Tomorrow Person', uhid: 'U2', phoneMasked: null },
        }),
        row({
          consultationId: 'c',
          expiresInDays: -1,
          status: 'EXPIRED',
          patient: { id: 'c', name: 'Gone Person', uhid: 'U3', phoneMasked: null },
        }),
      ]),
    );
    render(<RxInbox canMark canPrint canLog={false} canSettings={false} />);
    await screen.findByText('Today Person');
    expect(screen.getByText(copy.expires.today)).toBeTruthy();
    expect(screen.getByText(copy.expires.tomorrow)).toBeTruthy();
    expect(screen.getAllByText(copy.expires.expired).length).toBeGreaterThan(0);
  });

  it('searches after a short pause and asks the API with the text and the filter', async () => {
    jest.useFakeTimers();
    try {
      render(<RxInbox canMark canPrint canLog={false} canSettings={false} />);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10);
      });
      fireEvent.change(screen.getByLabelText(copy.searchLabel), { target: { value: 'asha' } });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(400);
      });
      expect(listMock).toHaveBeenLastCalledWith({ q: 'asha', filter: 'open', page: 1 });
      fireEvent.click(screen.getByRole('button', { name: copy.filters.all! }));
      await act(async () => {
        await jest.advanceTimersByTimeAsync(400);
      });
      expect(listMock).toHaveBeenLastCalledWith({ q: 'asha', filter: 'all', page: 1 });
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens a prescription once, shows the full phone, and marks a line', async () => {
    getMock.mockResolvedValue(detail());
    markMock.mockResolvedValue({
      ok: true,
      data: { id: 'l1', state: 'BOUGHT_OUTSIDE', status: 'BOUGHT_OUTSIDE' },
    });
    render(<RxInbox canMark canPrint canLog={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.card.open }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('9876543210')).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: `${copy.detail.markedLabel.replace('{medicine}', 'Paracetamol')}: ${copy.detail.marks.BOUGHT_OUTSIDE}`,
      }),
    );
    await waitFor(() => expect(markMock).toHaveBeenCalledWith('l1', 'BOUGHT_OUTSIDE'));
    await waitFor(() =>
      expect(
        [...dialog.querySelectorAll('[data-slot="badge"]')].map((b) => b.textContent),
      ).toContain(copy.lineStatus.BOUGHT_OUTSIDE),
    );
    expect(getMock).toHaveBeenCalledTimes(1); // the mark updates the line in place, no second open
  });

  it('without the mark permission there are no mark buttons', async () => {
    getMock.mockResolvedValue(detail());
    render(<RxInbox canMark={false} canPrint={false} canLog={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.card.open }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Paracetamol');
    expect(
      within(dialog).queryByRole('button', { name: new RegExp(copy.detail.marks.NOT_TAKEN!) }),
    ).toBeNull();
  });

  it('an expired prescription offers no marks, and a refusal shows in words', async () => {
    getMock.mockResolvedValue(detail({ status: 'EXPIRED', expiresInDays: -1 }));
    render(<RxInbox canMark canPrint canLog={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.card.open }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Paracetamol');
    expect(
      within(dialog).queryByRole('button', { name: new RegExp(copy.detail.marks.NOT_TAKEN!) }),
    ).toBeNull();
  });

  it('a refused mark is shown in words', async () => {
    getMock.mockResolvedValue(detail());
    markMock.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'PHARMACY_CONFLICT',
      reason: 'LINE_ALREADY_GIVEN',
    });
    render(<RxInbox canMark canPrint canLog={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.card.open }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(
      await within(dialog).findByRole('button', {
        name: `${copy.detail.markedLabel.replace('{medicine}', 'Paracetamol')}: ${copy.detail.marks.NOT_TAKEN}`,
      }),
    );
    expect(await within(dialog).findByText(copy.errors.conflicts.LINE_ALREADY_GIVEN!)).toBeTruthy();
  });

  it('the view log and the days setting only appear for people who may use them', async () => {
    const first = render(<RxInbox canMark canPrint canLog={false} canSettings={false} />);
    await screen.findByText('Asha Rao');
    expect(screen.queryByRole('button', { name: copy.views.log! })).toBeNull();
    expect(screen.queryByLabelText(copy.settings.label)).toBeNull();
    first.unmount();

    logMock.mockResolvedValue({
      ok: true,
      data: {
        page: 1,
        pageSize: 50,
        total: 1,
        items: [
          {
            id: 'g1',
            action: 'OPEN',
            createdAt: '2026-12-05T07:00:00.000Z',
            consultationId: 'c1',
            viewer: { id: 'u1', name: 'Person ph' },
            patient: { id: 'p1', name: 'Asha Rao', uhid: 'UH100' },
          },
        ],
      },
    });
    daysMock.mockResolvedValue({ ok: true, data: { prescriptionValidDays: 5 } });
    render(<RxInbox canMark canPrint canLog canSettings />);
    await screen.findByText('Asha Rao');
    const input = screen.getByLabelText(copy.settings.label) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('3'));
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: copy.settings.save }));
    expect(await screen.findByText(copy.settings.invalid)).toBeTruthy();
    expect(daysMock).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: copy.settings.save }));
    await waitFor(() => expect(daysMock).toHaveBeenCalledWith(5));
    fireEvent.click(screen.getByRole('button', { name: copy.views.log! }));
    expect(await screen.findByText('Person ph')).toBeTruthy();
    expect(screen.getByText(copy.log.actions.OPEN!)).toBeTruthy();
  });

  it('the print link needs the print permission and goes to the pharmacy print page', async () => {
    getMock.mockResolvedValue(detail());
    const withPrint = render(<RxInbox canMark canPrint canLog={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.card.open }));
    const link = await screen.findByRole('link', { name: copy.detail.print });
    expect(link.getAttribute('href')).toBe('/app/pharmacy/prescriptions/c1/print');
    withPrint.unmount();
    render(<RxInbox canMark canPrint={false} canLog={false} canSettings={false} />);
    fireEvent.click(await screen.findByRole('button', { name: copy.card.open }));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('link', { name: copy.detail.print })).toBeNull();
  });

  it('shows the empty message and a load error with a retry', async () => {
    listMock.mockResolvedValueOnce({ ok: false, status: 500, code: 'UNAVAILABLE' });
    render(<RxInbox canMark canPrint canLog={false} canSettings={false} />);
    const retry = await screen.findByRole('button', { name: staffCopy.states.retry });
    listMock.mockResolvedValue(list([]));
    fireEvent.click(retry);
    expect(await screen.findByText(copy.emptyInbox)).toBeTruthy();
  });
});
