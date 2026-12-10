import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PatientRowActions } from '@/components/patients/patient-row-actions';
import { staffCopy } from '@/config/staff-copy';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const printMock = jest.fn(async () => undefined);
jest.mock('@/lib/print/direct-print', () => ({
  printDirect: (...a: unknown[]) => printMock(...(a as [])),
  printPaths: jest.requireActual('@/lib/print/direct-print').printPaths,
}));

const apiMock = jest.fn();
jest.mock('@/lib/patients/client', () => ({
  ...jest.requireActual('@/lib/patients/client'),
  patientsApi: (...a: unknown[]) => apiMock(...a),
}));

const a = staffCopy.patients.search.actions;

function setup() {
  const notice = jest.fn();
  render(<PatientRowActions patientId="p1" name="Vasanthi Bhat" canWrite onNotice={notice} />);
  fireEvent.click(screen.getByRole('button', { name: a.print.replace('{name}', 'Vasanthi Bhat') }));
  return notice;
}

beforeEach(() => {
  printMock.mockClear();
  apiMock.mockReset();
});

describe('the print menu of a patient row', () => {
  it('the file label prints directly, with no lookup and no preview page', async () => {
    const notice = setup();
    fireEvent.click(screen.getByRole('menuitem', { name: a.printFileLabel }));
    await waitFor(() => expect(printMock).toHaveBeenCalledWith('/app/patients/p1/card'));
    expect(apiMock).not.toHaveBeenCalled();
    expect(notice).toHaveBeenCalledWith(a.printing);
  });

  it('the visit token and the fee receipt print the last visit', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { items: [{ id: 'v9' }], total: 1 } });
    setup();
    fireEvent.click(screen.getByRole('menuitem', { name: a.printVisitToken }));
    await waitFor(() => expect(printMock).toHaveBeenCalledWith('/app/opd/visits/v9/token'));
    expect(apiMock.mock.calls[0]![0]).toContain('/visits?page=1&pageSize=1');
  });

  it('says so when the patient has no visit yet, and prints nothing', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { items: [], total: 0 } });
    const notice = setup();
    fireEvent.click(screen.getByRole('menuitem', { name: a.printFeeReceipt }));
    await waitFor(() => expect(notice).toHaveBeenCalledWith(a.noVisit));
    expect(printMock).not.toHaveBeenCalled();
  });
});
