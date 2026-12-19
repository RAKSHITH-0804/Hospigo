import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
        types: ['STAFF', 'DOCTOR_FEES', 'TESTS', 'RADIOLOGY_SCANS', 'MEDICINES', 'SUPPLIERS'],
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
    expect(screen.queryByText(copy.uploadNotYet)).toBeNull();
    await waitFor(() => expect(screenProps).toHaveBeenCalled());
    expect(screenProps.mock.calls.at(-1)![0]).toMatchObject({
      base: '/api/staff/indigo/hospitals/h1/imports',
      allowPrices: true,
      onlyTypes: ['TESTS', 'DOCTOR_FEES', 'MEDICINES', 'SUPPLIERS', 'RADIOLOGY_SCANS', 'STAFF'],
    });
  });

  it('every step has its own Download sample and Upload buttons; the file chosen is handed to the one preview below', async () => {
    api.mockResolvedValue({
      ok: true,
      data: { types: ['STAFF', 'TESTS'], counts, modules: ['OPD'] },
    });
    const { container } = render(<HqDataUpload hospitalId="h1" canUpload />);
    expect(await screen.findByText(copy.uploadSteps.doctorFees!)).toBeTruthy();
    // six rows with six Upload buttons; a list that is not offered has no sample link and its Upload button is off
    expect(screen.getAllByRole('link', { name: new RegExp(copy.uploadSample) })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: new RegExp(copy.uploadChoose) })).toHaveLength(6);
    expect(
      screen
        .getByRole('link', { name: `${copy.uploadSample}: ${copy.uploadSteps.tests}` })
        .getAttribute('href'),
    ).toBe('/api/staff/indigo/hospitals/h1/imports/templates/TESTS');
    expect(
      (
        screen.getByRole('button', {
          name: `${copy.uploadChoose}: ${copy.uploadSteps.suppliers}`,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    // the form of the screen below is hidden: the rows are the only buttons
    await waitFor(() => expect(screenProps).toHaveBeenCalled());
    expect(screenProps.mock.calls.at(-1)![0]).toMatchObject({ hideForm: true, external: null });
    // choosing a file on the Tests row hands that file to the screen as a Tests upload
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    const file = new File(['x'], 'tests.xlsx');
    fireEvent.click(
      screen.getByRole('button', { name: `${copy.uploadChoose}: ${copy.uploadSteps.tests}` }),
    );
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() =>
      expect(screenProps.mock.calls.at(-1)![0].external).toMatchObject({ type: 'TESTS', file }),
    );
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
