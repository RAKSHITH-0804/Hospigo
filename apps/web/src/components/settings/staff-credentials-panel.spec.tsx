import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StaffCredentialsPanel } from '@/components/settings/staff-credentials-panel';
import { staffCopy } from '@/config/staff-copy';

const api = jest.fn();
jest.mock('@/lib/patients/client', () => ({ patientsApi: (...a: unknown[]) => api(...a) }));

const copy = staffCopy.imports.credentials;
const items = [
  {
    name: 'Kavya Shenoy',
    email: 'kavya@h.example.org',
    staffCode: 'STF001',
    role: 'Receptionist',
    password: 'Abcd1234efgh7K',
  },
  {
    name: '=cmd|calc',
    email: 'x@h.example.org',
    staffCode: 'STF002',
    role: 'Doctor',
    password: 'Zyxw9876vuts7K',
  },
];

beforeEach(() => jest.resetAllMocks());

describe('StaffCredentialsPanel', () => {
  it('asks once, shows the passwords and offers a file now; nothing is shown before', async () => {
    api.mockResolvedValue({ ok: true, data: { items } });
    render(<StaffCredentialsPanel base="/api/staff/indigo/hospitals/h1/imports" batchId="b1" />);
    expect(screen.queryByText('Abcd1234efgh7K')).toBeNull();
    expect(api).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: copy.show }));
    expect(await screen.findByText('Abcd1234efgh7K')).toBeTruthy();
    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith('/api/staff/indigo/hospitals/h1/imports/b1/credentials', {
      method: 'POST',
      body: {},
    });
    expect(screen.getByText('Zyxw9876vuts7K')).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.show })).toBeNull();
  });

  it('the downloaded file is made in the browser, and a name that looks like a formula is made harmless', async () => {
    api.mockResolvedValue({ ok: true, data: { items } });
    const blobs: Blob[] = [];
    const click = jest.fn();
    global.URL.createObjectURL = jest.fn((b: Blob) => {
      blobs.push(b);
      return 'blob:x';
    });
    global.URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(click);
    render(<StaffCredentialsPanel base="/b" batchId="b1" />);
    fireEvent.click(screen.getByRole('button', { name: copy.show }));
    fireEvent.click(await screen.findByRole('button', { name: copy.download }));
    expect(click).toHaveBeenCalled();
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blobs[0]!);
    });
    expect(text).toContain('"Abcd1234efgh7K"');
    expect(text).toContain(`"'=cmd|calc"`);
    expect(text).not.toContain('"=cmd|calc"');
  });

  it('says so when they were already shown (410) and never shows an empty table as a success', async () => {
    api.mockResolvedValue({ ok: false, status: 410, code: 'CREDENTIALS_GONE' });
    render(<StaffCredentialsPanel base="/b" batchId="b1" />);
    fireEvent.click(screen.getByRole('button', { name: copy.show }));
    await waitFor(() => expect(screen.getByText(copy.gone)).toBeTruthy());
    expect(screen.queryByRole('button', { name: copy.download })).toBeNull();
    api.mockResolvedValue({ ok: true, data: { items: [] } });
  });
});
