import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdmissionsList } from '@/components/ipd/admissions-list';
import { AdmissionSlip } from '@/components/ipd/admission-slip';
import { BedBoardScreen } from '@/components/ipd/bed-board';
import { NewAdmissionScreen } from '@/components/ipd/new-admission';
import { PatientFile } from '@/components/ipd/patient-file';
import { staffCopy } from '@/config/staff-copy';
import { banner, lineOf } from '@/test/form-errors';
import { formatDate, formatDateAndTime, hospitalLocalToIso } from '@/lib/format-datetime';
import type { AdmissionFile, BedBoard } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

const get = jest.fn();
const send = jest.fn();
const board = jest.fn();
const rates = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  loadRoomRates: () => rates(),
  loadBoard: () => board(),
  loadRooms: () => board(),
  ipdGet: (...a: unknown[]) => get(...a),
  ipdSend: (...a: unknown[]) => send(...a),
}));
const patients = jest.fn();
jest.mock('@/lib/patients/client', () => ({
  ...jest.requireActual('@/lib/patients/client'),
  patientsApi: (...a: unknown[]) => patients(...a),
}));
const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh: jest.fn(), back: jest.fn() }),
  usePathname: () => '/app/ipd',
}));

const copy = staffCopy.ipd;

const beds: BedBoard = {
  categories: [{ id: 'c-gen', name: 'General' }],
  wards: [
    {
      id: 'w-men',
      name: 'Men ward',
      categoryId: 'c-gen',
      categoryName: 'General',
      gender: 'MALE_ONLY',
      beds: [
        { id: 'b-1', bedNo: 1, status: 'AVAILABLE', occupant: null },
        {
          id: 'b-2',
          bedNo: 2,
          status: 'OCCUPIED',
          occupant: {
            admissionId: 'adm-1',
            ipNumber: '2026/0001',
            name: 'Suresh Patil',
            admittedAt: '2026-11-22T06:00:00.000Z',
          },
        },
        { id: 'b-3', bedNo: 3, status: 'CLEANING', occupant: null },
      ],
    },
    {
      id: 'w-women',
      name: 'Women ward',
      categoryId: 'c-gen',
      categoryName: 'General',
      gender: 'FEMALE_ONLY',
      beds: [{ id: 'b-4', bedNo: 1, status: 'AVAILABLE', occupant: null }],
    },
  ],
  waiting: [
    {
      admissionId: 'adm-2',
      ipNumber: '2026/0002',
      name: 'Kavya Shetty',
      uhid: 'UH2',
      gender: 'F',
      admittedAt: '2026-11-24T04:00:00.000Z',
    },
  ],
};

const emptyAccount = {
  open: true,
  admittedOn: '2026-11-20',
  today: '2026-11-24',
  postedPaise: 0,
  pendingPaise: 0,
  chargesPaise: 0,
  discountPaise: 0,
  balancePaise: 0,
  discountAboveCharges: false,
  billAlertPaise: 0,
  billAlert: false,
  depositPaise: 0,
  refundedPaise: 0,
  depositHeldPaise: 0,
  toPayPaise: 0,
  deposits: [],
  refundablePaise: 0,
  refunds: [],
  refundRequests: [],
  unsigned: [],
  pending: [],
  charges: [],
  discounts: [],
};

const file: AdmissionFile = {
  id: 'adm-1',
  ipNumber: '2026/0001',
  status: 'ADMITTED',
  admittedAt: '2026-11-22T06:00:00.000Z',
  source: 'EMERGENCY',
  reason: 'Fever',
  referredBy: null,
  mlc: true,
  insured: false,
  insurerName: null,
  policyNumber: null,
  attender: { name: 'Asha Patil', relation: 'Wife', phone: '9876543210', address: null },
  patient: { id: 'p1', name: 'Suresh Patil', uhid: 'UH1', gender: 'M', ageYears: 58, phone: null },
  recordedAdmittedAt: null,
  version: 0,
  cancelled: null,
  changes: [],
  consultantId: 'doc-1',
  consultantName: 'Dr. Prakash Rao',
  bed: { bedId: 'b-2', wardName: 'Men ward', bedNo: 2, bedsInWard: 3, categoryName: 'General' },
  history: [
    {
      id: 'h1',
      bedId: 'b-2',
      wardName: 'Men ward',
      bedNo: 2,
      bedsInWard: 3,
      categoryName: 'General',
      from: '2026-11-22T06:00:00.000Z',
      to: null,
      reason: null,
    },
  ],
};

beforeEach(() => {
  for (const m of [get, send, board, patients, push]) m.mockReset();
  board.mockResolvedValue({ ok: true, data: beds });
  rates.mockReset().mockResolvedValue({
    ok: true,
    data: { items: [{ categoryId: 'c-gen', name: 'General', ratePaise: 100_000 }] },
  });
  send.mockResolvedValue({ ok: true, data: { id: 'adm-9' } });
});

describe('Bed board with patients', () => {
  it('shows who is in a bed and who waits; only an allotter gets the buttons', () => {
    const { rerender } = render(
      <BedBoardScreen initial={beds} initialErrorCode={null} canSetup={false} />,
    );
    expect(screen.getByText('Suresh Patil')).toBeTruthy();
    expect(screen.getByText('Kavya Shetty')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Suresh Patil' })).toBeNull();
    expect(screen.queryByRole('button', { name: `Kavya Shetty: ${copy.waiting.give}` })).toBeNull();
    rerender(
      <BedBoardScreen initial={beds} initialErrorCode={null} canSetup={false} canAllot canRead />,
    );
    expect(screen.getByText(/2026\/0001 · Day \d+/)).toBeTruthy();
    // the two numbers of a patient waiting for a bed say which is which
    expect(screen.getByText('IP 2026/0002 · UHID UH2')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Suresh Patil' }).getAttribute('href')).toBe(
      '/app/ipd/admissions/adm-1',
    );
    expect(screen.getByRole('button', { name: `Kavya Shetty: ${copy.waiting.give}` })).toBeTruthy();
  });

  it('marks a bed cleaned once', async () => {
    render(<BedBoardScreen initial={beds} initialErrorCode={null} canSetup={false} canAllot />);
    const button = screen.getByRole('button', {
      name: `Men ward, bed 3: ${copy.waiting.cleaned}`,
    });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(board).toHaveBeenCalled());
    expect(send.mock.calls).toEqual([['POST', 'beds/b-3/cleaned']]);
  });

  it('gives a waiting patient a bed, offering only wards that take them', async () => {
    render(<BedBoardScreen initial={beds} initialErrorCode={null} canSetup={false} canAllot />);
    fireEvent.click(screen.getByRole('button', { name: `Kavya Shetty: ${copy.waiting.give}` }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: /General/ }));
    expect(within(dialog).queryByRole('button', { name: 'Men ward, bed 1' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Women ward' }));
    fireEvent.click(within(dialog).getByRole('button', { name: copy.waiting.give }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('POST', 'admissions/adm-2/bed', { bedId: 'b-4' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('New admission', () => {
  const patient = {
    id: 'p-7',
    uhid: 'UH7',
    name: 'Mahesh Hegde',
    gender: 'M',
    ageYears: 40,
    phone: '9000000001',
  };

  const show = (canAllot = true) =>
    render(
      <NewAdmissionScreen
        doctors={[{ id: 'd-1', name: 'Dr. Prakash Rao', department: null }]}
        canAllot={canAllot}
        canRegister={false}
      />,
    );

  async function choosePatient() {
    jest.useFakeTimers();
    patients.mockResolvedValue({ ok: true, data: { items: [patient] } });
    fireEvent.change(screen.getByLabelText(copy.admit.search), { target: { value: 'Mahesh' } });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(300);
    });
    jest.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: /Mahesh Hegde/ }));
  }

  it('has no deposit field anywhere', async () => {
    const { container } = show();
    await screen.findByText(copy.picker.choosePatient);
    expect(container.textContent).not.toMatch(/deposit/i);
  });

  const fillIn = async () => {
    await choosePatient();
    fireEvent.change(screen.getByLabelText(copy.admit.consultant, { exact: false }), {
      target: { value: 'd-1' },
    });
    fireEvent.change(screen.getByLabelText(copy.admit.reason, { exact: false }), {
      target: { value: 'Fever' },
    });
  };

  it('refuses a half typed admission time, and sends a whole one on the hospital clock', async () => {
    send.mockResolvedValue({ ok: true, data: { id: 'adm-9' } });
    show(false);
    await fillIn();
    const time = screen.getByLabelText(copy.admit.admittedAt);
    const admit = screen.getByRole('button', { name: copy.admit.withoutBed });
    fireEvent.change(time, { target: { value: '24-11-2026' } });
    fireEvent.click(admit);
    expect(banner()).toBe(copy.admit.halfTime);
    expect(lineOf(time)).toBe(copy.fieldErrors.halfTime);
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(time, { target: { value: '24-11-2026 10:00' } });
    fireEvent.click(admit);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![2]).toMatchObject({ admittedAt: '2026-11-24T04:30:00.000Z' });
  });

  it('does not carry a half typed time over to another patient', async () => {
    show(false);
    await fillIn();
    fireEvent.change(screen.getByLabelText(copy.admit.admittedAt), {
      target: { value: '24-11' },
    });
    fireEvent.click(screen.getByRole('button', { name: copy.admit.change }));
    patients.mockResolvedValue({
      ok: true,
      data: { items: [{ ...patient, id: 'p-8', name: 'Suma Rao' }] },
    });
    jest.useFakeTimers();
    fireEvent.change(screen.getByLabelText(copy.admit.search), { target: { value: 'Suma' } });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(300);
    });
    jest.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: /Suma Rao/ }));
    expect((screen.getByLabelText(copy.admit.admittedAt) as HTMLInputElement).value).toBe('');
  });

  it('asks for the patient and a bed, then admits once with the chosen bed', async () => {
    show();
    const admit = screen.getByRole('button', { name: copy.admit.confirm });
    const lines = copy.fieldErrors;
    fireEvent.click(admit);
    expect(banner()).toBe(copy.admit.needPatient);
    expect(lineOf(screen.getByLabelText(copy.admit.search))).toBe(lines.patient);
    expect(document.activeElement).toBe(screen.getByLabelText(copy.admit.search));
    await choosePatient();
    fireEvent.click(admit);
    expect(banner()).toBe(copy.admit.needDoctor);
    const consultant = screen.getByLabelText(copy.admit.consultant, { exact: false });
    const reason = screen.getByLabelText(copy.admit.reason, { exact: false });
    expect(lineOf(consultant)).toBe(lines.consultant);
    expect(lineOf(reason)).toBe(lines.reason);
    expect(document.activeElement).toBe(consultant);
    fireEvent.change(consultant, { target: { value: 'd-1' } });
    expect(lineOf(consultant)).toBeNull();
    fireEvent.click(admit);
    expect(banner()).toBe(copy.admit.needReason);
    expect(document.activeElement).toBe(reason);
    fireEvent.change(reason, { target: { value: 'Fever' } });
    fireEvent.click(admit);
    expect(banner()).toBe(copy.admit.needBed);
    fireEvent.click(await screen.findByRole('button', { name: /General/ }));
    fireEvent.click(admit);
    // the free beds are the next step: they are marked, with the line under them
    expect(lineOf(screen.getByRole('group', { name: copy.picker.wards }))).toBe(lines.bed);
    fireEvent.click(screen.getByRole('button', { name: 'Men ward, bed 1' }));
    expect(screen.queryByText(lines.bed)).toBeNull();
    fireEvent.click(admit);
    fireEvent.click(admit);
    await waitFor(() => expect(push).toHaveBeenCalledWith('/app/ipd/admissions/adm-9'));
    expect(send).toHaveBeenCalledTimes(1);
    const [method, path, body] = send.mock.calls[0]!;
    expect([method, path]).toEqual(['POST', 'admissions']);
    expect(body).toMatchObject({ patientId: 'p-7', bedId: 'b-1', reason: 'Fever', mlc: false });
    expect(body).not.toHaveProperty('admittedAt');
    expect((body as { idempotencyKey: string }).idempotencyKey.length).toBeGreaterThanOrEqual(8);
  });

  const billing = (scope: ParentNode = document.body) => {
    const group = within(scope as HTMLElement).getByRole('group', { name: copy.admit.billing });
    return {
      selfPay: within(group).getByRole('button', { name: copy.admit.selfPay }),
      insurance: within(group).getByRole('button', { name: copy.admit.insurance }),
    };
  };
  const admitWithoutBed = async () => {
    fireEvent.change(screen.getByLabelText(copy.admit.consultant, { exact: false }), {
      target: { value: 'd-1' },
    });
    fireEvent.change(screen.getByLabelText(copy.admit.reason, { exact: false }), {
      target: { value: 'Fever' },
    });
    fireEvent.click(screen.getByRole('button', { name: copy.admit.withoutBed }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    return send.mock.calls[0]![2] as Record<string, unknown>;
  };

  it('starts at Self-pay; Insurance asks for the insurer and card and says so in the summary', async () => {
    show(false);
    await choosePatient();
    const { selfPay, insurance } = billing();
    const summary = screen.getByRole('region', { name: copy.admit.summaryTitle });
    expect(selfPay.getAttribute('aria-pressed')).toBe('true');
    expect(insurance.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByLabelText(copy.admit.insurer)).toBeNull();
    expect(within(summary).getByText(copy.admit.selfPay)).toBeTruthy();

    fireEvent.click(insurance);
    expect(insurance.getAttribute('aria-pressed')).toBe('true');
    expect(selfPay.getAttribute('aria-pressed')).toBe('false');
    expect(within(summary).getByText(copy.admit.insurance)).toBeTruthy();
    expect(within(summary).queryByText(copy.admit.selfPay)).toBeNull();
    fireEvent.change(screen.getByLabelText(copy.admit.insurer), {
      target: { value: 'National Insurance' },
    });
    fireEvent.change(screen.getByLabelText(copy.admit.policy), { target: { value: 'NI-1' } });
    expect(await admitWithoutBed()).toMatchObject({
      insured: true,
      insurerName: 'National Insurance',
      policyNumber: 'NI-1',
    });
  });

  it('going back to Self-pay hides the insurer fields and admits as self-pay', async () => {
    show(false);
    await choosePatient();
    fireEvent.click(billing().insurance);
    fireEvent.click(billing().selfPay);
    expect(screen.queryByLabelText(copy.admit.insurer)).toBeNull();
    expect(screen.queryByLabelText(copy.admit.policy)).toBeNull();
    expect(await admitWithoutBed()).toMatchObject({ insured: false });
  });

  it('shows the rate on the room card and in the summary; a clerk who gives no bed still sees them', async () => {
    const { unmount } = show();
    await choosePatient();
    const card = await screen.findByRole('button', { name: /General/ });
    await waitFor(() => expect(card.textContent).toContain('₹1,000.00 per day'));
    expect(screen.getByText(copy.picker.ratesToday)).toBeTruthy();
    fireEvent.click(card);
    fireEvent.click(screen.getByRole('button', { name: 'Men ward, bed 1' }));
    const summary = screen.getByRole('region', { name: copy.admit.summaryTitle });
    expect(within(summary).getByText(copy.admit.summaryRate)).toBeTruthy();
    expect(within(summary).getByText('₹1,000.00 per day')).toBeTruthy();
    unmount();
    show(false);
    const list = await screen.findByRole('region', { name: copy.picker.ratesTitle });
    expect(list.textContent).toContain('General₹1,000.00 per day');
  });

  it('shows no rate, and no error, to someone the API refuses', async () => {
    rates.mockResolvedValue({ ok: false, status: 403, code: 'FORBIDDEN' });
    show();
    await choosePatient();
    await screen.findByRole('button', { name: /General/ });
    expect(screen.queryByText(/per day/)).toBeNull();
    expect(screen.queryByText(copy.picker.ratesFailed)).toBeNull();
  });

  it('says the rates could not be loaded, and never that no rate is set', async () => {
    rates.mockResolvedValue({ ok: false, status: 500, code: 'INTERNAL' });
    const { unmount } = show();
    await choosePatient();
    await screen.findByText(copy.picker.ratesFailed);
    fireEvent.click(await screen.findByRole('button', { name: /General/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Men ward, bed 1' }));
    const summary = screen.getByRole('region', { name: copy.admit.summaryTitle });
    expect(within(summary).queryByText(copy.admit.summaryRate)).toBeNull();
    expect(screen.queryByText(copy.picker.noRate)).toBeNull();
    unmount();
    show(false);
    const list = await screen.findByRole('region', { name: copy.picker.ratesTitle });
    await waitFor(() => expect(list.textContent).toContain(copy.picker.ratesFailed));
  });

  it('saves without a bed, and shows a refusal in words', async () => {
    send.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'IPD_CONFLICT',
      reason: 'PATIENT_ALREADY_ADMITTED',
    });
    show(false);
    expect(screen.queryByRole('button', { name: copy.admit.confirm })).toBeNull();
    await choosePatient();
    fireEvent.change(screen.getByLabelText(copy.admit.consultant, { exact: false }), {
      target: { value: 'd-1' },
    });
    fireEvent.change(screen.getByLabelText(copy.admit.reason, { exact: false }), {
      target: { value: 'Fever' },
    });
    fireEvent.click(screen.getByRole('button', { name: copy.admit.withoutBed }));
    await waitFor(() => expect(banner()).toBe(copy.errors.conflicts.PATIENT_ALREADY_ADMITTED));
    expect(screen.getByText(copy.fieldErrors.patientAdmitted)).toBeTruthy();
    expect(send.mock.calls[0]![2]).not.toHaveProperty('bedId');
  });
});

describe('Admissions list and patient file', () => {
  it('lists admissions and asks again when the filter changes', async () => {
    get.mockResolvedValue({ ok: true, data: { items: [], total: 0, page: 1, pageSize: 25 } });
    render(
      <AdmissionsList
        initial={{ items: [], total: 0, insuredInHospital: 0, page: 1, pageSize: 25 }}
        initialErrorCode={null}
        doctors={[]}
        categories={[]}
      />,
    );
    expect(screen.getByText(copy.admissions.empty)).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: copy.admissions.filterAll }));
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(get.mock.calls[0]![0]).toBe('admissions?status=all&page=1');
  });

  it('asks the list again for one billing type', async () => {
    get.mockResolvedValue({
      ok: true,
      data: { items: [], total: 0, insuredInHospital: 0, page: 1, pageSize: 25 },
    });
    render(
      <AdmissionsList
        initial={{ items: [], total: 0, insuredInHospital: 0, page: 1, pageSize: 25 }}
        initialErrorCode={null}
        doctors={[]}
        categories={[]}
      />,
    );
    fireEvent.change(screen.getByLabelText(copy.admissions.billing), {
      target: { value: 'insurance' },
    });
    await waitFor(() =>
      expect(get.mock.calls[0]![0]).toBe('admissions?status=in&page=1&billing=insurance'),
    );
  });

  it('shows the day of the stay, a status chip and a way to open each file', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-24T06:00:00.000Z'));
    const row = {
      id: 'adm-1',
      ipNumber: '2026/0001',
      patientName: 'Suresh Patil',
      uhid: 'UH1',
      consultantName: 'Dr. Prakash Rao',
      admittedAt: '2026-11-22T06:00:00.000Z',
      status: 'ADMITTED' as const,
      insured: false,
      bed: null,
    };
    render(
      <AdmissionsList
        initial={{
          items: [row, { ...row, id: 'adm-2', ipNumber: '2026/0002', status: 'CANCELLED' }],
          total: 2,
          insuredInHospital: 1,
          page: 1,
          pageSize: 25,
        }}
        initialErrorCode={null}
        doctors={[]}
        categories={[]}
      />,
    );
    jest.useRealTimers();
    expect(screen.getByText(/day 3/)).toBeTruthy();
    expect(screen.getAllByText(copy.admit.selfPay).length).toBeGreaterThan(0);
    expect(screen.getByText(copy.admissions.insured)).toBeTruthy();
    expect(screen.getByText(copy.statuses.CANCELLED!)).toBeTruthy();
    expect(
      screen.getByRole('link', { name: `${copy.admissions.open} 2026/0001` }).getAttribute('href'),
    ).toBe('/app/ipd/admissions/adm-1');
    expect(screen.queryByText(copy.admissions.admittedToday)).toBeNull();
  });

  const view = (props: Partial<Parameters<typeof PatientFile>[0]> = {}) => (
    <PatientFile
      admissionId="adm-1"
      initial={file}
      initialErrorCode={null}
      canAllot={false}
      canEdit={false}
      canAdmin={false}
      {...props}
    />
  );
  const button = (name: string) => screen.queryByRole('button', { name });

  it('shows the file; each button only for who may', () => {
    const { rerender } = render(view());
    // the page is the inpatient file; the patient is named on the card under it
    expect(screen.getByRole('heading', { level: 1, name: copy.file.title })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Suresh Patil' })).toBeTruthy();
    // the consultant is on the card and in the overview
    expect(screen.getAllByText('Dr. Prakash Rao')).toHaveLength(2);
    // the IP number is the first row of the admission details
    const first = screen.getByText(copy.admit.ipNumber, { selector: 'dt' });
    expect(first.closest('.ipd-details')?.querySelector('dt')).toBe(first);
    expect(first.nextElementSibling?.textContent).toBe(file.ipNumber);
    for (const name of [copy.file.transfer, copy.file.edit, copy.file.cancel]) {
      expect(button(name)).toBeNull();
    }
    rerender(view({ canAllot: true, canEdit: true }));
    expect(button(copy.file.transfer)).toBeTruthy();
    expect(button(copy.file.edit)).toBeTruthy();
    expect(button(copy.file.cancel)).toBeNull();
    expect(button(copy.file.correctTime)).toBeNull();
    rerender(view({ canAdmin: true }));
    expect(button(copy.file.cancel)).toBeTruthy();
    expect(button(copy.file.correctTime)).toBeTruthy();
  });

  it('shows money on Overview and a Charges tab only with the right to see charges', async () => {
    const account = {
      open: true,
      admittedOn: '2026-11-22',
      today: '2026-11-24',
      postedPaise: 100_000,
      pendingPaise: 0,
      chargesPaise: 100_000,
      discountPaise: 0,
      balancePaise: 100_000,
      discountAboveCharges: false,
      billAlertPaise: 0,
      billAlert: false,
      depositPaise: 0,
      refundedPaise: 0,
      depositHeldPaise: 0,
      toPayPaise: 100_000,
      deposits: [],
      refundablePaise: 0,
      refunds: [],
      refundRequests: [],
      unsigned: [],
      pending: [],
      charges: [],
      discounts: [],
    };
    const without = render(view());
    // the Orders tab is for everyone who may open the file; Charges is not
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      staffCopy.ipd.file.tabOverview,
      staffCopy.ipd.file.tabOrders,
    ]);
    without.unmount();
    // the page passes the account from the start, never later
    const money = { initial: account, errorCode: null, canWrite: false, canApprove: false };
    render(view({ money }));
    expect(screen.getByRole('region', { name: copy.file.moneySoFar })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: copy.file.tabCharges }));
    expect(screen.getByRole('region', { name: copy.money.billSoFar })).toBeTruthy();
    expect(button(copy.money.addCharge)).toBeNull();
  });

  it('names a visit that was taken back, and says who received a deposit', () => {
    const at = '2026-11-23T06:00:00.000Z';
    const account = {
      open: true,
      admittedOn: '2026-11-22',
      today: '2026-11-24',
      postedPaise: 0,
      pendingPaise: 0,
      chargesPaise: 0,
      discountPaise: 0,
      balancePaise: 0,
      discountAboveCharges: false,
      billAlertPaise: 0,
      billAlert: false,
      depositPaise: 50_000,
      refundedPaise: 0,
      depositHeldPaise: 50_000,
      toPayPaise: -50_000,
      deposits: [
        {
          id: 'r-1',
          receiptNumber: 'R26/00001',
          amountPaise: 50_000,
          mode: 'Cash',
          referenceNo: null,
          at,
          by: 'Anitha Gowda',
        },
      ],
      refundablePaise: 50_000,
      refunds: [],
      refundRequests: [],
      unsigned: [],
      pending: [],
      discounts: [],
      charges: [
        {
          id: 'c-1',
          kind: 'CONSULTANT_VISIT',
          source: 'TALLY' as const,
          date: '2026-11-22',
          description: 'Dr. Prakash Rao',
          quantity: 1,
          unitPricePaise: 30_000,
          amountPaise: 30_000,
          reversed: { at, by: 'Dr. Prakash Rao', reason: 'Written twice', bySystem: false },
        },
      ],
    };
    render(
      view({ money: { initial: account, errorCode: null, canWrite: false, canApprove: false } }),
    );
    expect(
      screen.getByText(
        fill(copy.file.eventChargeReversed, { what: 'Consultant visit: Dr. Prakash Rao' }),
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: copy.file.tabCharges }));
    const log = screen.getByRole('table', { name: copy.money.log });
    expect(
      within(log).getByText(fill(copy.money.logReceivedBy, { name: 'Anitha Gowda' })),
    ).toBeTruthy();
  });

  it('says on Overview when the charges could not be read', () => {
    render(
      view({
        money: { initial: null, errorCode: 'UNAVAILABLE', canWrite: false, canApprove: false },
      }),
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('region', { name: copy.file.moneySoFar })).toBeNull();
  });

  it('refuses a half typed transfer time', async () => {
    board.mockResolvedValue({ ok: true, data: beds });
    render(view({ canAllot: true }));
    await act(async () => {
      fireEvent.click(button(copy.file.transfer)!);
    });
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(copy.picker.categories), {
      target: { value: 'c-gen' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.picker.freeBed), {
      target: { value: 'b-1' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.file.transferReason), {
      target: { value: 'Quieter room' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.file.transferAt), {
      target: { value: '24-11-2026' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: copy.file.move }));
    });
    expect(lineOf(within(dialog).getByLabelText(copy.file.transferAt))).toBe(copy.admit.halfTime);
    expect(send).not.toHaveBeenCalled();
  });

  it('transfers from the two lists, saying where from, from when and what it changes', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-24T06:00:00.000Z'));
    board.mockResolvedValue({ ok: true, data: beds });
    render(view({ canAllot: true }));
    await act(async () => {
      fireEvent.click(button(copy.file.transfer)!);
    });
    jest.useRealTimers();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Men ward, bed 2 goes to cleaning/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(copy.picker.categories), {
      target: { value: 'c-gen' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.picker.freeBed), {
      target: { value: 'b-1' },
    });
    expect(within(dialog).getByRole('status').textContent).toContain('General, Men ward, bed 1');
    // today's rate on both boxes
    expect(within(dialog).getAllByText(/Today's rate: ₹1,000.00 per day/)).toHaveLength(2);
    fireEvent.change(within(dialog).getByLabelText(copy.file.transferReason), {
      target: { value: 'Quieter room' },
    });
    get.mockResolvedValue({ ok: true, data: file });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: copy.file.move }));
    });
    expect(send).toHaveBeenCalledWith('POST', 'admissions/adm-1/transfer', {
      bedId: 'b-1',
      fromBedId: 'b-2',
      reason: 'Quieter room',
    });
  });

  it.each([
    [
      'says on a transfer that the rates could not be loaded',
      { ok: false, status: 500, code: 'INTERNAL' },
      copy.picker.ratesFailed,
    ],
    [
      'says on a transfer that the new room has no rate',
      { ok: true, data: { items: [{ categoryId: 'c-gen', name: 'General', ratePaise: null }] } },
      copy.picker.noRate,
    ],
  ])('%s', async (_name, answer, words) => {
    board.mockResolvedValue({ ok: true, data: beds });
    rates.mockResolvedValue(answer);
    render(view({ canAllot: true }));
    await act(async () => {
      fireEvent.click(button(copy.file.transfer)!);
    });
    const dialog = screen.getByRole('dialog');
    fireEvent.change(await within(dialog).findByLabelText(copy.picker.categories), {
      target: { value: 'c-gen' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.picker.freeBed), {
      target: { value: 'b-1' },
    });
    expect(dialog.textContent).toContain(words);
    expect(dialog.textContent).not.toContain('per day');
  });

  it('cancels only with a reason, then shows who and why and offers no more changes', async () => {
    const cancelled: AdmissionFile = {
      ...file,
      status: 'CANCELLED',
      bed: null,
      cancelled: { at: '2026-11-24T05:00:00.000Z', by: 'Meera Nair', reason: 'Wrong patient' },
    };
    get.mockResolvedValue({ ok: true, data: cancelled });
    render(view({ canAdmin: true, canEdit: true, canAllot: true }));
    fireEvent.click(button(copy.file.cancel)!);
    fireEvent.click(button(copy.file.cancelConfirm)!);
    expect(banner(screen.getByRole('dialog'))).toBeNull();
    expect(lineOf(screen.getByLabelText(copy.file.cancelReason))).toBe(copy.fieldErrors.reason);
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(copy.file.cancelReason), {
      target: { value: 'Wrong patient' },
    });
    await act(async () => {
      fireEvent.click(button(copy.file.cancelConfirm)!);
    });
    expect(send).toHaveBeenCalledWith('POST', 'admissions/adm-1/cancel', {
      reason: 'Wrong patient',
    });
    const notice = screen
      .getAllByRole('alert')
      .map((a) => a.textContent)
      .join(' ');
    expect(notice).toContain('Meera Nair');
    expect(notice).toContain('Wrong patient');
    for (const name of [copy.file.edit, copy.file.cancel, copy.file.transfer, copy.waiting.give]) {
      expect(button(name)).toBeNull();
    }
  });

  it('sends an edit with the version it showed, keeping a doctor who has left', async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve({ ok: true, data: path === 'doctors' ? { items: [] } : file }),
    );
    render(view({ canEdit: true }));
    await act(async () => {
      fireEvent.click(button(copy.file.edit)!);
    });
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(copy.admit.reason, { exact: false }), {
      target: { value: 'Dengue' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: copy.setup.save }));
    });
    expect(send).toHaveBeenCalledWith(
      'PUT',
      'admissions/adm-1/details',
      expect.objectContaining({ version: 0, reason: 'Dengue', consultantId: 'doc-1', mlc: true }),
    );
  });

  it('shows the billing type on Edit details without buttons: it has its own window', async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve({ ok: true, data: path === 'doctors' ? { items: [] } : file }),
    );
    render(view({ canEdit: true }));
    await act(async () => {
      fireEvent.click(button(copy.file.edit)!);
    });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('group', { name: copy.admit.billing })).toBeNull();
    expect(within(dialog).getByText(copy.admit.selfPay)).toBeTruthy();
  });

  it('changes the billing type in its own window, and only with a reason', async () => {
    get.mockResolvedValue({ ok: true, data: file });
    render(view({ canBilling: true }));
    await act(async () => {
      fireEvent.click(button(staffCopy.ipd.billingChange.action)!);
    });
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(copy.admit.insurer), {
      target: { value: 'National Insurance' },
    });
    const save = () =>
      fireEvent.click(within(dialog).getByRole('button', { name: copy.setup.save }));
    await act(async () => {
      save();
    });
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(staffCopy.ipd.billingChange.reason), {
      target: { value: 'Card brought in later' },
    });
    await act(async () => {
      save();
    });
    expect(send).toHaveBeenCalledWith(
      'POST',
      'admissions/adm-1/billing',
      expect.objectContaining({ insured: true, reason: 'Card brought in later' }),
    );
  });

  it('lists old and new values of each change in words', () => {
    render(
      view({
        initial: {
          ...file,
          changes: [
            {
              id: 'ch-1',
              at: '2026-11-23T04:00:00.000Z',
              by: 'Meera Nair',
              reason: null,
              fields: [
                { field: 'insured', old: false, new: true },
                { field: 'referredBy', old: null, new: 'Dr. Kavya Shetty' },
              ],
            },
          ],
        },
      }),
    );
    expect(screen.getByText('Insurance: No to Yes')).toBeTruthy();
    expect(screen.getByText('Referred by: nothing to Dr. Kavya Shetty')).toBeTruthy();
  });

  describe('a corrected admission time', () => {
    const recorded = '2026-11-22T06:00:00.000Z';
    const corrected = '2026-11-20T03:30:00.000Z';
    const moved = '2026-11-23T06:00:00.000Z';
    const stays = (first: string) => [
      { ...file.history[0]!, from: first, to: moved },
      { ...file.history[0]!, id: 'h2', bedId: 'b-1', bedNo: 1, from: moved, reason: 'Nearer' },
    ];
    const changed: AdmissionFile = {
      ...file,
      admittedAt: corrected,
      recordedAdmittedAt: recorded,
      history: stays(recorded),
    };
    const rowsOf = (name: string) =>
      within(screen.getByRole('table', { name }))
        .getAllByRole('row')
        .map((r) => r.textContent);

    it('starts the first bed stay at the corrected time; the records keep theirs', () => {
      render(view({ initial: changed, canAllot: true }));
      const history = rowsOf(copy.file.history);
      expect(history[1]).toContain(formatDateAndTime(corrected));
      expect(history[1]).not.toContain(formatDateAndTime(recorded));
      expect(history[2]).toContain(formatDateAndTime(moved));
      // the activity list says what was recorded, and when
      const bedGiven = rowsOf(copy.file.activity).find((r) =>
        r?.includes(fill(copy.file.eventBed, { bed: 'Men ward, bed 2' })),
      );
      expect(bedGiven).toContain(formatDateAndTime(recorded));
      const label = screen.getByText(copy.file.recordedLabel);
      expect(label.nextElementSibling?.textContent).toBe(formatDateAndTime(recorded));
      // the move window keeps the stored time of the stay it is in: a move before it is refused
      fireEvent.click(screen.getByRole('button', { name: copy.file.transfer }));
      expect(screen.getByRole('dialog').textContent).toContain(
        fill(copy.file.since, { date: formatDate(moved) }),
      );
    });

    it('keeps the stored time of a first stay that is still the current one, in the move window', () => {
      render(
        view({
          initial: { ...changed, history: [{ ...file.history[0]!, from: recorded }] },
          canAllot: true,
        }),
      );
      fireEvent.click(screen.getByRole('button', { name: copy.file.transfer }));
      expect(screen.getByRole('dialog').textContent).toContain(
        fill(copy.file.since, { date: formatDate(recorded) }),
      );
    });

    it('leaves a bed given after admission at its own time', () => {
      const later = '2026-11-22T09:00:00.000Z';
      render(view({ initial: { ...changed, history: stays(later) } }));
      expect(rowsOf(copy.file.history)[1]).toContain(formatDateAndTime(later));
    });

    it('moves the room history and the "Admitted to" line of the tally to the corrected day', async () => {
      get.mockImplementation((path: string) =>
        Promise.resolve(
          path === 'admissions/adm-1/tally'
            ? {
                ok: true,
                data: { open: true, admittedOn: '2026-11-20', today: '2026-11-24', entries: [] },
              }
            : { ok: true, data: { items: [] } },
        ),
      );
      const money = {
        initial: emptyAccount,
        errorCode: null,
        canWrite: false,
        canApprove: false,
      };
      render(view({ initial: changed, money, tally: { canWrite: false, canSign: false } }));
      fireEvent.click(screen.getByRole('tab', { name: copy.file.tabCharges }));
      expect(rowsOf(copy.money.roomHistory)[1]).toContain(formatDateAndTime(corrected));
      fireEvent.click(screen.getByRole('tab', { name: copy.tally.tab }));
      const table = await screen.findByRole('table', { name: copy.tally.record });
      const days = [...table.querySelectorAll('.tally-day-name')].map((d) => d.textContent);
      expect(days).toEqual([
        `23 Nov${fill(copy.tally.movedTo, { bed: 'Men ward, bed 1' })}`,
        `20 Nov${fill(copy.tally.admittedTo, { bed: 'Men ward, bed 2' })}`,
      ]);
    });
  });

  it('the slip carries the IP number and the bed, and no amounts', () => {
    const { container } = render(
      <AdmissionSlip
        file={file}
        hospitalName="Nandavana Hospital"
        branchName="Hubballi Main"
        address=""
        contact=""
      />,
    );
    expect(screen.getByText('2026/0001')).toBeTruthy();
    expect(screen.getByText('General, Men ward, bed 2')).toBeTruthy();
    expect(screen.getByText('Asha Patil, Wife · 9876543210')).toBeTruthy();
    expect(screen.getByText(copy.sources.EMERGENCY!)).toBeTruthy();
    // the reason for admission is never printed
    expect(container.textContent).not.toContain(file.reason);
    expect(container.textContent).not.toMatch(/₹|deposit/i);
  });
});

describe('a date and time typed by the hospital', () => {
  it('is read on the hospital clock, not the browser one', () => {
    expect(hospitalLocalToIso('2026-11-24T10:00', 'Asia/Kolkata')).toBe('2026-11-24T04:30:00.000Z');
    expect(hospitalLocalToIso('', 'Asia/Kolkata')).toBe('');
  });
});
