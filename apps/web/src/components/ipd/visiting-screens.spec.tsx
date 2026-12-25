/** @jest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  AdmissionFields,
  detailsBody,
  EMPTY_DETAILS,
  OUTSIDE_CHOICE,
} from '@/components/ipd/admission-fields';
import { TallySection } from '@/components/ipd/tally-section';
import { TallyToSign } from '@/components/ipd/tally-to-sign';
import { VisitingDoctorsCard } from '@/components/ipd/visiting-doctors';
import { isVisitingDoctorOnly } from '@/config/modules/ipd';
import { staffCopy } from '@/config/staff-copy';
import { landingPathFor } from '@/lib/auth/landing';
import { isAllowedIpdCall } from '@/lib/ipd/routes';
import { fill } from '@/lib/opd/clinical-format';

const get = jest.fn();
const send = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  ipdGet: (...args: unknown[]) => get(...args),
  ipdSend: (...args: unknown[]) => send(...args),
}));

const copy = staffCopy.ipd.visiting;

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
});

describe('the consultant boxes and an outside doctor', () => {
  const doctors = [
    { id: 'doc-1', name: 'Dr. Prakash Rao', department: null },
    {
      id: 'vis-1',
      name: 'Dr. Kavya Nair (visiting)',
      department: null,
      visiting: true as const,
      cannotSign: true as const,
    },
  ];
  const fields = (value: typeof EMPTY_DETAILS, onChange = jest.fn()) => {
    render(
      <AdmissionFields value={value} onChange={onChange} disabled={false} doctors={doctors} />,
    );
    return onChange;
  };

  it('offers to make the referring doctor the consultant, filling in the name', () => {
    const onChange = fields({ ...EMPTY_DETAILS, referredBy: 'Dr. Anil Shetty' });
    fireEvent.click(
      screen.getByRole('button', {
        name: fill(copy.makeConsultant, { name: 'Dr. Anil Shetty' }),
      }),
    );
    expect(onChange).toHaveBeenCalledWith({
      consultantId: OUTSIDE_CHOICE,
      outsideName: 'Dr. Anil Shetty',
    });
  });

  it('asks name and phone of a new one, and says when the chosen one cannot sign', () => {
    fields({ ...EMPTY_DETAILS, consultantId: OUTSIDE_CHOICE });
    expect(screen.getByLabelText(copy.name)).toBeTruthy();
    expect(screen.getByLabelText(copy.phone)).toBeTruthy();
    cleanup();
    fields({ ...EMPTY_DETAILS, consultantId: 'vis-1' });
    expect(screen.getByText(copy.cannotSignChosen)).toBeTruthy();
    expect(screen.queryByLabelText(copy.name)).toBeNull();
  });

  it('sends either a chosen doctor or the new one, never both', () => {
    const typed = {
      ...EMPTY_DETAILS,
      consultantId: OUTSIDE_CHOICE,
      outsideName: 'Dr. Anil Shetty',
      outsidePhone: '9876500000',
    };
    const body = detailsBody(typed);
    expect(body).toMatchObject({
      outsideDoctor: { name: 'Dr. Anil Shetty', phone: '9876500000' },
    });
    expect(Object.keys(body)).not.toContain('consultantId');
    expect(Object.keys(body)).not.toContain('outsideName');
    expect(detailsBody({ ...typed, consultantId: 'doc-1' })).not.toHaveProperty('outsideDoctor');
  });
});

describe("a visiting doctor's own login", () => {
  it('lands on the signing page and nothing else', () => {
    expect(isVisitingDoctorOnly(['ipd.tally.sign'])).toBe(true);
    expect(isVisitingDoctorOnly(['ipd.tally.sign', 'ipd.admissions.read'])).toBe(false);
    expect(landingPathFor(['ipd.tally.sign'], ['IPD'])).toBe('/app/ipd/tally');
  });

  it('lists their own patients, with no link to a file', () => {
    render(
      <TallyToSign
        initial={{ doctor: true, days: [] }}
        initialErrorCode={null}
        canOpenFiles={false}
        patients={[
          {
            admissionId: 'adm-1',
            ipNumber: '2026/0001',
            patientName: 'Suresh Patil',
            bed: null,
            consultant: true,
          },
        ]}
      />,
    );
    expect(screen.getByText('Suresh Patil')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('may call only the listed addresses through the web server', () => {
    for (const [method, path] of [
      ['GET', 'tally/patients'],
      ['POST', 'tally/entry-1/fee'],
      ['POST', 'admissions/adm-12/billing'],
      ['POST', 'visiting-doctors/vis-12/login/end'],
    ] as const) {
      expect(isAllowedIpdCall(method, path.split('/'))).not.toBeNull();
    }
    expect(isAllowedIpdCall('GET', ['visiting-doctors', 'vis-12', 'login'])).toBeNull();
  });
});

describe('the visiting doctors card', () => {
  const list = (canLink: boolean) => ({
    ok: true,
    data: {
      canEdit: canLink,
      canLink,
      logins: [{ userId: 'user-1', name: 'Kavya Nair', email: 'kavya@hospital.example.org' }],
      items: [
        {
          id: 'vis-12',
          name: 'Dr. Kavya Nair',
          phone: '9876543210',
          registrationNo: null,
          active: true,
          login: null,
          canSignHere: false,
        },
      ],
    },
  });

  it('lets the Super Admin link a listed login, and shows no button to others', async () => {
    get.mockResolvedValue(list(false));
    await act(async () => {
      render(<VisitingDoctorsCard onChanged={jest.fn()} />);
    });
    expect(screen.getByText('Dr. Kavya Nair')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Link/ })).toBeNull();
    cleanup();
    get.mockResolvedValue(list(true));
    send.mockResolvedValue({ ok: true, data: { id: 'vis-12' } });
    await act(async () => {
      render(<VisitingDoctorsCard onChanged={jest.fn()} />);
    });
    fireEvent.click(
      screen.getByRole('button', { name: fill(copy.linkTitle, { name: 'Dr. Kavya Nair' }) }),
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(copy.login), { target: { value: 'user-1' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: copy.link }));
    });
    expect(send).toHaveBeenCalledWith('POST', 'visiting-doctors/vis-12/login', {
      userId: 'user-1',
    });
  });
});

describe('the amount of one visit', () => {
  const entry = {
    id: 'entry-1',
    date: '2026-11-23',
    kind: 'VISIT',
    itemName: null,
    quantity: 1,
    doctorId: 'vis-12',
    doctorName: 'Dr. Kavya Nair (visiting)',
    enteredBy: 'Meera Nair',
    enteredAt: '2026-11-23T04:00:00.000Z',
    reversesId: null,
    reason: null,
    reversedById: null,
    signed: null,
    mine: false,
    canSign: false,
  };
  const show = async (extra: object) => {
    get.mockResolvedValue({
      ok: true,
      data: {
        open: true,
        admittedOn: '2026-11-22',
        today: '2026-11-24',
        entries: [{ ...entry, ...extra }],
      },
    });
    await act(async () => {
      render(
        <TallySection
          admissionId="adm-1"
          canWrite={false}
          canSign={false}
          moves={[]}
          onChanged={jest.fn()}
        />,
      );
    });
  };
  const action = new RegExp(`^${staffCopy.ipd.feeChange.actionTitle.split('{')[0]!}`);

  it('is changed in paise with a reason, by who the server says may', async () => {
    send.mockResolvedValue({ ok: true, data: { id: 'fee-1' } });
    await show({ amountPaise: 40000, canChangeFee: true });
    fireEvent.click(screen.getByRole('button', { name: action }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(staffCopy.ipd.feeChange.amount), {
      target: { value: '550' },
    });
    fireEvent.change(within(dialog).getByLabelText(staffCopy.ipd.feeChange.reason), {
      target: { value: 'Night call' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: staffCopy.ipd.feeChange.action }));
    });
    expect(send).toHaveBeenCalledWith(
      'POST',
      'tally/entry-1/fee',
      expect.objectContaining({
        pricePaise: 55000,
        previousPricePaise: 40000,
        reason: 'Night call',
      }),
    );
  });

  it('shows no button and no amount when the server sends neither, and says who cannot sign', async () => {
    await show({ cannotSign: true });
    expect(screen.queryByRole('button', { name: /amount/i })).toBeNull();
    expect(screen.queryByText(/₹/)).toBeNull();
    expect(screen.getByText(copy.cannotSign)).toBeTruthy();
  });
});
