import { render, screen } from '@testing-library/react';
import PharmacyPage from './pharmacy/page';
import PharmacyUploadPage from './pharmacy/upload/page';
import { staffCopy } from '@/config/staff-copy';

let permissions: string[] = [];
const redirectMock = jest.fn((to: string) => {
  throw new Error(`REDIRECT:${to}`);
});
const fetchMock = jest.fn();

jest.mock('next/navigation', () => ({
  redirect: (to: string) => redirectMock(to),
  RedirectType: { push: 'push', replace: 'replace' },
}));
jest.mock('@/lib/auth/guards', () => ({
  requireKind: jest.fn(async () => ({
    kind: 'HOSPITAL',
    permissions,
    activeBranchId: 'b-main',
  })),
}));
jest.mock('@/lib/patients/server', () => ({
  fetchStaffOnServer: (...a: unknown[]) => fetchMock(...a),
  serverErrorCode: () => 'UNAVAILABLE',
}));
jest.mock('@/lib/pharmacy/client', () => ({
  listMedicines: jest.fn(),
  createMedicine: jest.fn(),
  updateMedicine: jest.fn(),
  setMedicineBranch: jest.fn(),
}));
jest.mock('@/lib/imports/client', () => ({
  listImports: jest.fn(),
  getImport: jest.fn(),
  importRows: jest.fn(),
  importAction: jest.fn(),
  uploadImport: jest.fn(),
  templateHref: (type: string) => `/api/staff/imports/templates/${type}`,
}));

const copy = staffCopy.pharmacy;

const medicines = {
  items: [
    {
      id: 'm1',
      code: 'PCM500',
      name: 'Paracetamol 500',
      composition: null,
      form: null,
      active: true,
      strength: null,
      unit: null,
      packSize: 1,
      manufacturer: null,
      schedule: 'NONE',
      hsnCode: null,
      reorderLevel: 0,
      disabledBranchIds: [],
    },
  ],
  total: 1,
  page: 1,
  pageSize: 25,
  units: ['TABLET'],
  schedules: ['NONE', 'H'],
  branches: [{ id: 'b-main', code: 'MAIN', name: 'Main', canEdit: true }],
};

beforeEach(() => {
  redirectMock.mockClear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ status: 'ok', data: medicines });
});

describe('Pharmacy page, Medicines tab (P1-1)', () => {
  it('shows the Medicines tab with the first page of the list for a person who may read masters', async () => {
    permissions = ['pharmacy.masters.read'];
    render(await PharmacyPage());
    expect(screen.getByRole('tab', { name: copy.tabs.medicines })).toBeTruthy();
    expect(screen.getByText('Paracetamol 500')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/pharmacy/medicines');
    // read only: no Add, no Upload
    expect(screen.queryByRole('button', { name: copy.medicines.add })).toBeNull();
    expect(screen.queryByRole('link', { name: copy.medicines.upload })).toBeNull();
  });

  it('a person who may write also gets Add and Upload', async () => {
    permissions = ['pharmacy.masters.read', 'pharmacy.masters.write'];
    render(await PharmacyPage());
    expect(screen.getByRole('button', { name: copy.medicines.add })).toBeTruthy();
    expect(screen.getByRole('link', { name: copy.medicines.upload })).toBeTruthy();
  });

  it('without masters.read there is no tab, the list is not even asked for, and the empty home stays', async () => {
    permissions = ['pharmacy.stock.read', 'pharmacy.prescriptions.print'];
    render(await PharmacyPage());
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByText(copy.home.emptyTitle)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('when the list cannot be loaded the tab says so and offers to try again', async () => {
    permissions = ['pharmacy.masters.read'];
    fetchMock.mockResolvedValue({ status: 'error' });
    render(await PharmacyPage());
    expect(screen.getByText(staffCopy.errors.unreachable)).toBeTruthy();
    expect(screen.getByRole('button', { name: staffCopy.states.retry })).toBeTruthy();
  });
});

describe('Pharmacy upload page (P1-1)', () => {
  it('sends a person without masters.write back to the dashboard', async () => {
    permissions = ['pharmacy.masters.read'];
    await expect(PharmacyUploadPage()).rejects.toThrow('REDIRECT:/app?notice=no-permission');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offers the medicines list and nothing else, with a way back', async () => {
    permissions = ['pharmacy.masters.write'];
    fetchMock.mockResolvedValue({
      status: 'ok',
      data: { items: [], total: 0, page: 1, pageSize: 10 },
    });
    render(await PharmacyUploadPage());
    expect(screen.getByRole('link', { name: copy.upload.back }).getAttribute('href')).toBe(
      '/app/pharmacy',
    );
    const select = screen.getByLabelText(staffCopy.imports.typeLabel) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['MEDICINES']);
    expect(screen.getByRole('link', { name: staffCopy.imports.sample }).getAttribute('href')).toBe(
      '/api/staff/imports/templates/MEDICINES',
    );
  });
});
