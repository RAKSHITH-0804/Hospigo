import { act, fireEvent, render, screen, within } from '@testing-library/react';
import IpdApprovalsPage from '@/app/app/ipd/refunds/page';
import { ApprovalsScreen } from '@/components/ipd/approvals-screen';
import { IpdDashboard } from '@/components/ipd/ipd-dashboard';
import { PatientFile } from '@/components/ipd/patient-file';
import { notificationIdsFor } from '@/config/notifications';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { isAllowedIpdCall } from '@/lib/ipd/routes';
import type { AdmissionFile, CancelList, IpdCounts, RefundList } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { banner } from '@/test/form-errors';

const get = jest.fn();
const send = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  loadDepositOptions: () => Promise.resolve({ ok: false, status: 403, code: 'FORBIDDEN' }),
  ipdGet: (...a: unknown[]) => get(...a),
  ipdSend: (...a: unknown[]) => send(...a),
}));

const permissions = jest.fn<string[], []>();
const redirect = jest.fn((to: string) => {
  throw new Error(`redirect ${to}`);
});
jest.mock('next/navigation', () => ({
  redirect: (to: string) => redirect(to),
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}));
jest.mock('@/lib/auth/guards', () => ({
  requireKind: () => Promise.resolve({ permissions: permissions() }),
}));
const fetchOnServer = jest.fn();
jest.mock('@/lib/patients/server', () => ({
  fetchStaffOnServer: (path: string) => fetchOnServer(path),
  serverErrorCode: () => 'FORBIDDEN',
}));

const words = staffCopy.ipd.approvals;
const copy = staffCopy.ipd.cancelRequests;
const fileCopy = staffCopy.ipd.file;

const cancelList = (mine = false): CancelList => ({
  counts: { waiting: 1, approvedThisMonth: 0, declinedThisMonth: 0 },
  waiting: [
    {
      id: 'cr-1',
      admissionId: 'adm-1',
      ipNumber: '2026/0001',
      patientName: 'Suresh Patil',
      reason: 'Admitted the wrong patient',
      status: 'REQUESTED',
      requestedAt: '2026-11-23T05:00:00.000Z',
      requestedBy: 'Anitha Gowda',
      decidedAt: null,
      decidedBy: null,
      decisionNote: null,
      orderName: null,
      mine,
      bed: null,
      dailyChargesPaise: 180_000,
      unsignedTally: 2,
    },
  ],
  decided: [],
});
const refundList: RefundList = {
  counts: { waiting: 0, approvedThisMonth: 0, rejectedThisMonth: 0 },
  waiting: [],
  decided: [],
};

const button = (name: string) => screen.queryByRole('button', { name });
const press = async (name: string, within_: HTMLElement = document.body) => {
  await act(async () => {
    fireEvent.click(within(within_).getByRole('button', { name }));
  });
};

beforeEach(() => {
  get.mockReset();
  send.mockReset().mockResolvedValue({ ok: true, data: { id: 'x' } });
  fetchOnServer.mockReset();
  redirect.mockClear();
});

describe('the Approvals screen, card by card', () => {
  const screenFor = async (held: string[]) => {
    permissions.mockReturnValue(held);
    fetchOnServer.mockImplementation(async (path: string) => ({
      status: 'ok',
      data: path.includes('cancellation') ? cancelList() : refundList,
    }));
    render(await IpdApprovalsPage());
    return fetchOnServer.mock.calls.map((c) => c[0] as string);
  };

  it('shows only the cancellations to who may cancel but not approve refunds', async () => {
    expect(await screenFor(['ipd.setup.write'])).toEqual(['/ipd/cancellation-requests']);
    expect(screen.getByText(copy.requests)).toBeTruthy();
    expect(screen.queryByText(words.requests)).toBeNull();
    expect(screen.queryByText(words.loadError)).toBeNull();
  });

  it('shows only the refunds to who may approve refunds but not cancel', async () => {
    expect(await screenFor(['ipd.refunds.approve'])).toEqual(['/ipd/refund-requests']);
    expect(screen.getByText(words.requests)).toBeTruthy();
    expect(screen.queryByText(copy.requests)).toBeNull();
  });

  it('shows both to who holds both, and nothing to who holds neither', async () => {
    await screenFor(['ipd.refunds.approve', 'ipd.setup.write']);
    expect(screen.getByText(words.requests)).toBeTruthy();
    expect(screen.getByText(copy.requests)).toBeTruthy();
    permissions.mockReturnValue(['ipd.admissions.create']);
    await expect(IpdApprovalsPage()).rejects.toThrow('notice=no-permission');
  });

  const render_ = (list: CancelList) =>
    render(
      <ApprovalsScreen
        refunds={false}
        initial={null}
        initialErrorCode={null}
        cancellations={{ initial: list, errorCode: null }}
      />,
    );

  it('says what approving undoes, and sends the approval', async () => {
    get.mockResolvedValue({ ok: true, data: cancelList() });
    render_(cancelList());
    expect(document.body.textContent).toContain(`${copy.daily}: ${formatPaise(180_000)}`);
    expect(document.body.textContent).toContain(`${copy.unsigned}: 2`);
    await press(words.approve);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(copy.approveText);
    await press(copy.approveSubmit, dialog);
    expect(send).toHaveBeenCalledWith('POST', 'cancellation-requests/cr-1/approve', {});
  });

  it('needs a note to decline, and says why an approval was refused', async () => {
    render_(cancelList());
    await press(words.decline);
    let dialog = screen.getByRole('dialog');
    await press(words.decline, dialog);
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(words.declineNote), {
      target: { value: 'The patient is here' },
    });
    get.mockResolvedValue({ ok: true, data: cancelList() });
    await press(words.decline, dialog);
    expect(send).toHaveBeenCalledWith('POST', 'cancellation-requests/cr-1/reject', {
      note: 'The patient is here',
    });

    send.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'IPD_CONFLICT',
      reason: 'HAS_DEPOSIT',
    });
    await press(words.approve);
    dialog = screen.getByRole('dialog');
    await press(copy.approveSubmit, dialog);
    expect(banner(dialog)).toBe(staffCopy.ipd.errors.conflicts.HAS_DEPOSIT);
  });

  it('offers no decision on your own request', () => {
    render_(cancelList(true));
    expect(screen.getByText(words.own)).toBeTruthy();
    expect(button(words.approve)).toBeNull();
    expect(button(words.decline)).toBeNull();
  });
});

describe('the patient file', () => {
  const file = (over: Partial<AdmissionFile> = {}): AdmissionFile => ({
    id: 'adm-1',
    ipNumber: '2026/0001',
    status: 'ADMITTED',
    admittedAt: '2026-11-22T05:00:00.000Z',
    recordedAdmittedAt: null,
    version: 0,
    cancelled: null,
    cancelRequests: [],
    changes: [],
    source: 'OPD',
    reason: 'Observation',
    referredBy: null,
    mlc: false,
    insured: false,
    insurerName: null,
    policyNumber: null,
    attender: { name: null, relation: null, phone: null, address: null },
    patient: {
      id: 'p1',
      name: 'Suresh Patil',
      uhid: 'UH1',
      gender: 'M',
      ageYears: 40,
      phone: null,
    },
    consultantId: 'd1',
    consultantName: 'Dr. Prakash Rao',
    bed: null,
    history: [],
    ...over,
  });
  const show = (value: AdmissionFile, canAdmin = false) =>
    render(
      <PatientFile
        admissionId={value.id}
        initial={value}
        initialErrorCode={null}
        canAllot={false}
        canEdit
        canAdmin={canAdmin}
      />,
    );
  const request = {
    id: 'cr-1',
    status: 'REQUESTED' as const,
    reason: 'Admitted the wrong patient',
    at: '2026-11-23T05:00:00.000Z',
    by: 'Anitha Gowda',
    decidedAt: null,
    decidedBy: null,
    note: null,
  };

  it('lets who may admit but not cancel ask, with a reason and one key', async () => {
    get.mockResolvedValue({ ok: true, data: file() });
    send.mockResolvedValueOnce({
      ok: false,
      status: 409,
      code: 'IPD_CONFLICT',
      reason: 'HAS_DEPOSIT',
    });
    show(file());
    expect(button(fileCopy.cancel)).toBeNull();
    await press(fileCopy.askCancel);
    const dialog = screen.getByRole('dialog');
    await press(fileCopy.askCancelSubmit, dialog);
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(fileCopy.cancelReason), {
      target: { value: 'Wrong patient' },
    });
    await press(fileCopy.askCancelSubmit, dialog);
    expect(send).toHaveBeenCalledWith('POST', 'admissions/adm-1/cancellation-requests', {
      reason: 'Wrong patient',
      idempotencyKey: expect.any(String),
    });
    // a blocker is said at once
    expect(banner(dialog)).toBe(staffCopy.ipd.errors.conflicts.HAS_DEPOSIT);
  });

  it('keeps the one-step cancel for who may cancel, with no Ask to cancel', () => {
    show(file({ cancelRequests: [request] }), true);
    expect(button(fileCopy.cancel)).not.toBeNull();
    expect(button(fileCopy.askCancel)).toBeNull();
    expect(document.body.textContent).toContain('Anitha Gowda asked on');
  });

  it('shows that a request waits, and asks no second time', () => {
    show(file({ cancelRequests: [request] }));
    expect(button(fileCopy.askCancel)).toBeNull();
    expect(document.body.textContent).toContain('Admitted the wrong patient');
  });

  it('shows the answer of a declined request and lets it be asked again', () => {
    show(
      file({
        cancelRequests: [
          {
            ...request,
            status: 'DECLINED',
            decidedAt: '2026-11-23T06:00:00.000Z',
            decidedBy: 'Shobha Patil',
            note: 'The patient is here',
          },
        ],
      }),
    );
    expect(document.body.textContent).toContain('Shobha Patil declined the request');
    expect(
      screen.getByText(fill(fileCopy.eventCancelDeclined, { note: 'The patient is here' })),
    ).toBeTruthy();
    expect(button(fileCopy.askCancel)).not.toBeNull();
  });
});

describe('a request about one order', () => {
  const list: CancelList = {
    ...cancelList(),
    waiting: [
      {
        ...cancelList().waiting[0]!,
        orderName: 'X-ray chest PA view',
        orderPricePaise: 40_000,
        dailyChargesPaise: undefined,
        unsignedTally: 0,
      },
    ],
  };

  it('names the order and its charge, with nothing about a bed or the admission', async () => {
    get.mockResolvedValue({ ok: true, data: list });
    render(
      <ApprovalsScreen
        refunds={false}
        initial={null}
        initialErrorCode={null}
        cancellations={{ initial: list, errorCode: null }}
      />,
    );
    expect(document.body.textContent).toContain(`${copy.charge}: ${formatPaise(40_000)}`);
    expect(document.body.textContent).not.toContain(copy.unsigned);
    await press(words.approve);
    const dialog = screen.getByRole('dialog', {
      name: fill(copy.approveOrderTitle, { name: 'X-ray chest PA view' }),
    });
    expect(dialog.textContent).toContain(copy.approveOrderText);
    expect(dialog.textContent).not.toContain(copy.approveText);
    await press(copy.approveSubmit, dialog);
    expect(send).toHaveBeenCalledWith('POST', 'cancellation-requests/cr-1/approve', {});
  });

  it('opens and rings for who may cancel orders only', async () => {
    permissions.mockReturnValue(['ipd.discounts.approve']);
    fetchOnServer.mockResolvedValue({ status: 'ok', data: list });
    render(await IpdApprovalsPage());
    expect(fetchOnServer.mock.calls.map((c) => c[0])).toEqual(['/ipd/cancellation-requests']);
    expect(notificationIdsFor(['ipd.discounts.approve'], ['IPD'])).toContain('ipdCancellations');
    expect(notificationIdsFor(['ipd.orders.raise'], ['IPD'])).not.toContain('ipdCancellations');
  });
});

describe('dashboard and bell', () => {
  it('lists cancellations with the way to Approvals, for who may cancel only', () => {
    const counts: IpdCounts = {
      bedsInUse: 0,
      free: 0,
      cleaning: 0,
      admittedToday: 0,
      waiting: 0,
      admissionsByDay: [],
      cancellationsToApprove: 2,
    };
    const dashboard = staffCopy.ipd.dashboard;
    render(
      <IpdDashboard counts={counts} rooms={null} subtitle="x" canAdmit={false} canReadAdmissions />,
    );
    expect(screen.getByText(fill(dashboard.cancellationsLine, { n: '2' }))).toBeTruthy();
    expect(screen.getByRole('link', { name: dashboard.openApprovals }).getAttribute('href')).toBe(
      '/app/ipd/refunds',
    );
    expect(notificationIdsFor(['ipd.setup.write'], ['IPD'])).toContain('ipdCancellations');
    expect(notificationIdsFor(['ipd.admissions.create'], ['IPD'])).toEqual([]);
    expect(isAllowedIpdCall('GET', ['waiting', 'cancellations'])).not.toBeNull();
    expect(
      isAllowedIpdCall('POST', ['cancellation-requests', 'abc12345', 'approve']),
    ).not.toBeNull();
    expect(isAllowedIpdCall('DELETE' as 'POST', ['cancellation-requests'])).toBeNull();
  });
});
