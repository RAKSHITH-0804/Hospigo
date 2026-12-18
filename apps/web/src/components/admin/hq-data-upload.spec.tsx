import { render, screen, waitFor } from '@testing-library/react';
import { HqDataUpload } from '@/components/admin/hq-data-upload';
import { staffCopy } from '@/config/staff-copy';

const api = jest.fn();
jest.mock('@/lib/patients/client', () => ({ patientsApi: (...a: unknown[]) => api(...a) }));
const screenProps = jest.fn();
jest.mock('@/components/settings/imports-screen', () => ({
  ImportsScreen: (props: Record<string, unknown>) => {
    screenProps(props);
    return <div data-testid="imports-screen" />;
  },
}));

const copy = staffCopy.admin.hq;
const counts = {
  staff: 0,
  doctors: 0,
  doctorFees: 0,
  tests: 12,
  scans: 0,
  medicines: 0,
  suppliers: 0,
};

beforeEach(() => jest.resetAllMocks());

describe('HQ Data upload', () => {
  it('shows the order with what the hospital holds, warns about a missing doctor and a module that is off, and uploads through the HQ routes', async () => {
    api.mockResolvedValue({
      ok: true,
      data: {
        types: ['DOCTOR_FEES', 'TESTS', 'RADIOLOGY_SCANS', 'MEDICINES', 'SUPPLIERS'],
        counts,
        modules: ['OPD'],
      },
    });
    render(<HqDataUpload hospitalId="h1" canUpload />);
    expect(await screen.findByText(copy.uploadSteps.doctorFees!)).toBeTruthy();
    expect(api).toHaveBeenCalledWith('/api/staff/indigo/hospitals/h1/imports/readiness');
    // the six steps are in this order
    const steps = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(steps.map((t) => Object.values(copy.uploadSteps).find((s) => t.includes(s)))).toEqual([
      copy.uploadSteps.staff,
      copy.uploadSteps.doctorFees,
      copy.uploadSteps.tests,
      copy.uploadSteps.scans,
      copy.uploadSteps.medicines,
      copy.uploadSteps.suppliers,
    ]);
    expect(screen.getByText(copy.uploadThere.replace('{n}', '12'))).toBeTruthy();
    // no doctors: the fees step says so; Radiology and Pharmacy are off
    expect(screen.getByText(copy.uploadWarnDoctors)).toBeTruthy();
    expect(
      screen.getByText(copy.uploadWarnModule.replace('{module}', copy.moduleNames.RADIOLOGY!)),
    ).toBeTruthy();
    expect(
      screen.getAllByText(copy.uploadWarnModule.replace('{module}', copy.moduleNames.PHARMACY!)),
    ).toHaveLength(2);
    // the staff list is not built yet: "not available yet"
    expect(screen.getByText(copy.uploadNotYet)).toBeTruthy();
    await waitFor(() => expect(screenProps).toHaveBeenCalled());
    expect(screenProps.mock.calls.at(-1)![0]).toMatchObject({
      base: '/api/staff/indigo/hospitals/h1/imports',
      allowPrices: true,
      onlyTypes: ['TESTS', 'DOCTOR_FEES', 'MEDICINES', 'SUPPLIERS', 'RADIOLOGY_SCANS'],
    });
  });

  it('asks nothing without the permission, and says so', () => {
    render(<HqDataUpload hospitalId="h1" canUpload={false} />);
    expect(api).not.toHaveBeenCalled();
    expect(screen.getByText(copy.uploadNoAccess)).toBeTruthy();
  });

  it('says so when the hospital cannot be prepared (for example it has no Super Admin)', async () => {
    api.mockResolvedValue({ ok: false, status: 409, code: 'INDIGO_CONFLICT' });
    render(<HqDataUpload hospitalId="h1" canUpload />);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
