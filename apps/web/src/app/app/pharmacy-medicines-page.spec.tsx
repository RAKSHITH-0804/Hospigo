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
jest.mock('@/lib/pharmacy/supplier-client', () => ({
  listSuppliers: jest.fn(),
  createSupplier: jest.fn(),
  updateSupplier: jest.fn(),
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

/** The page of one list (the sidebar links to ?tab=); no tab asks for the default, the first list the person may open. */
const open = (tab?: string) =>
  PharmacyPage(tab ? { searchParams: Promise.resolve({ tab }) } : undefined);
/** Each list is a page of its own with its name as the title (there is no tab bar any more). */
const isOpen = (title: string) => screen.queryByRole('heading', { name: title }) !== null;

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
      unitsPerPack: 1,
      packsPerBox: null,
      packUnit: null,
      canBeSoldLoose: false,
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
  packUnits: ['STRIP'],
  schedules: ['NONE', 'H'],
  branches: [{ id: 'b-main', code: 'MAIN', name: 'Main', canEdit: true }],
};

const suppliers = {
  items: [
    {
      id: 's1',
      code: 'SUP001',
      name: 'Acme Distributors',
      contactPerson: null,
      phone: null,
      email: null,
      address: null,
      gstin: null,
      drugLicenceNo: null,
      active: true,
    },
  ],
  total: 1,
  page: 1,
  pageSize: 25,
};

beforeEach(() => {
  redirectMock.mockClear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (path: string) => ({
    status: 'ok',
    data: path === '/pharmacy/suppliers' ? suppliers : medicines,
  }));
});

describe('Pharmacy page, Medicines tab (P1-1)', () => {
  it('shows the Medicines tab with the first page of the list for a person who may read masters', async () => {
    permissions = ['pharmacy.masters.read'];
    render(await open('medicines'));
    expect(isOpen(copy.nav.items.medicines!)).toBe(true);
    expect(screen.getByText('Paracetamol 500')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/pharmacy/medicines');
    // read only: no Add, no Upload
    expect(screen.queryByRole('button', { name: copy.medicines.add })).toBeNull();
    expect(screen.queryByRole('link', { name: copy.medicines.upload })).toBeNull();
  });

  it('a person who may write also gets Add and Upload', async () => {
    permissions = ['pharmacy.masters.read', 'pharmacy.masters.write'];
    render(await open('medicines'));
    expect(screen.getByRole('button', { name: copy.medicines.add })).toBeTruthy();
    expect(screen.getByRole('link', { name: copy.medicines.upload })).toBeTruthy();
  });

  it('without masters.read there is no tab, the list is not even asked for, and the empty home stays', async () => {
    permissions = ['pharmacy.register.read'];
    render(await open('medicines'));
    expect(isOpen(copy.nav.items.medicines!)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalledWith('/pharmacy/medicines');
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringMatching(/medicines|suppliers/));
  });

  it('when the list cannot be loaded the tab says so and offers to try again', async () => {
    permissions = ['pharmacy.masters.read'];
    fetchMock.mockResolvedValue({ status: 'error' });
    render(await open('medicines'));
    expect(screen.getByText(staffCopy.errors.unreachable)).toBeTruthy();
    expect(screen.getByRole('button', { name: staffCopy.states.retry })).toBeTruthy();
  });
});

describe('Pharmacy page, Suppliers tab (P1-2)', () => {
  it('shows the Suppliers page, with the first page of the list fetched on the server (and only that list)', async () => {
    permissions = ['pharmacy.masters.read'];
    render(await open('suppliers'));
    expect(isOpen(copy.nav.items.suppliers!)).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith('/pharmacy/suppliers');
    expect(fetchMock).not.toHaveBeenCalledWith('/pharmacy/medicines');
    expect(screen.getByText('Acme Distributors')).toBeTruthy();
    // read only: no Add, no Upload
    expect(screen.queryByRole('button', { name: copy.suppliers.add })).toBeNull();
    expect(screen.queryByRole('link', { name: copy.suppliers.upload })).toBeNull();
  });

  it('a person who may write also gets Add and Upload on the Suppliers tab', async () => {
    permissions = ['pharmacy.masters.read', 'pharmacy.masters.write'];
    render(await open('suppliers'));
    expect(screen.getByRole('button', { name: copy.suppliers.add })).toBeTruthy();
    expect(screen.getByRole('link', { name: copy.suppliers.upload })).toBeTruthy();
  });

  it('a supplier list that cannot be loaded is said so on its tab', async () => {
    permissions = ['pharmacy.masters.read'];
    fetchMock.mockImplementation(async (path: string) =>
      path === '/pharmacy/suppliers' ? { status: 'error' } : { status: 'ok', data: medicines },
    );
    render(await open('suppliers'));
    expect(screen.getByText(staffCopy.errors.unreachable)).toBeTruthy();
  });

  it('opens on the tab named in the address (a Back link returns to where the person came from)', async () => {
    permissions = ['pharmacy.masters.read'];
    render(await open('suppliers'));
    expect(isOpen(copy.nav.items.suppliers!)).toBe(true);
    expect(isOpen(copy.nav.items.medicines!)).toBe(false);
  });

  it('a tab that does not exist or is not allowed in the address is ignored: the dashboard opens', async () => {
    permissions = ['pharmacy.masters.read'];
    render(await open('transfers'));
    // an address the person may not open falls back to the dashboard; no list is built or asked for
    expect(isOpen(copy.nav.items.medicines!)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalledWith('/pharmacy/medicines');
  });

  it('without masters.read there is no tab at all and neither list is asked for', async () => {
    permissions = ['pharmacy.register.read'];
    render(await open('suppliers'));
    expect(isOpen(copy.nav.items.suppliers!)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringMatching(/medicines|suppliers/));
  });
});

describe('Pharmacy upload page (P1-1)', () => {
  it('sends a person without masters.write back to the dashboard', async () => {
    permissions = ['pharmacy.masters.read'];
    await expect(PharmacyUploadPage()).rejects.toThrow('REDIRECT:/app?notice=no-permission');
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringMatching(/medicines|suppliers/));
  });

  it('offers the two Pharmacy lists and nothing else, with a way back', async () => {
    permissions = ['pharmacy.masters.write'];
    fetchMock.mockResolvedValue({
      status: 'ok',
      data: { items: [], total: 0, page: 1, pageSize: 10 },
    });
    render(await PharmacyUploadPage());
    expect(screen.getByRole('link', { name: copy.upload.back }).getAttribute('href')).toBe(
      '/app/pharmacy?tab=medicines',
    );
    const select = screen.getByLabelText(staffCopy.imports.typeLabel) as HTMLSelectElement;
    // the two Pharmacy lists, and none of the OPD lists
    expect([...select.options].map((o) => o.value)).toEqual(['MEDICINES', 'SUPPLIERS']);
    expect(screen.getByRole('link', { name: staffCopy.imports.sample }).getAttribute('href')).toBe(
      '/api/staff/imports/templates/MEDICINES',
    );
  });
});
