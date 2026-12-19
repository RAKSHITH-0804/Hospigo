import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SuppliersScreen } from '@/components/pharmacy/suppliers-screen';
import { staffCopy } from '@/config/staff-copy';
import type { SupplierRow, SuppliersResponse } from '@/lib/pharmacy/supplier-types';

const listMock = jest.fn();
const createMock = jest.fn();
const updateMock = jest.fn();
jest.mock('@/lib/pharmacy/supplier-client', () => ({
  listSuppliers: (...a: unknown[]) => listMock(...a),
  createSupplier: (...a: unknown[]) => createMock(...a),
  updateSupplier: (...a: unknown[]) => updateMock(...a),
}));

const copy = staffCopy.pharmacy.suppliers;

const row = (over: Partial<SupplierRow> = {}): SupplierRow => ({
  id: 's-acme',
  code: 'SUP001',
  name: 'Acme Distributors',
  contactPerson: 'R. Kumar',
  phone: '+91 98765 43210',
  email: 'orders@acme.example',
  address: '12 Market Road',
  gstin: '29ABCDE1234F1Z5',
  drugLicenceNo: 'KA-123',
  active: true,
  ...over,
});
const old = row({
  id: 's-old',
  code: 'SUP002',
  name: 'Old Traders',
  contactPerson: null,
  phone: null,
  email: null,
  gstin: null,
  drugLicenceNo: null,
  active: false,
});
const response = (items: SupplierRow[]): SuppliersResponse => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 25,
});

const renderScreen = (items = [row(), old], canWrite = true) =>
  render(<SuppliersScreen initial={response(items)} initialErrorCode={null} canWrite={canWrite} />);

beforeEach(() => {
  listMock.mockReset();
  createMock.mockReset();
  updateMock.mockReset();
});

describe('SuppliersScreen', () => {
  it('lists the suppliers with contact, GSTIN, licence and status in the words of the copy file', () => {
    renderScreen();
    const table = screen.getByRole('table', { name: copy.title });
    expect(within(table).getByText('Acme Distributors')).toBeTruthy();
    expect(within(table).getByText('SUP001')).toBeTruthy();
    expect(within(table).getByText('R. Kumar')).toBeTruthy();
    expect(within(table).getByText('+91 98765 43210 · orders@acme.example')).toBeTruthy();
    expect(within(table).getByText('29ABCDE1234F1Z5')).toBeTruthy();
    expect(within(table).getByText('KA-123')).toBeTruthy();
    expect(within(table).getByText(copy.statusActive)).toBeTruthy();
    expect(within(table).getByText(copy.statusInactive)).toBeTruthy();
  });

  it('someone who may only read sees the list and Download, with no Add, Edit or Upload', () => {
    renderScreen([row()], false);
    expect(screen.queryByRole('button', { name: copy.add })).toBeNull();
    expect(screen.queryByRole('button', { name: new RegExp(copy.edit) })).toBeNull();
    expect(screen.queryByRole('link', { name: copy.upload })).toBeNull();
    expect(screen.getByRole('link', { name: copy.download }).getAttribute('href')).toBe(
      '/api/staff/pharmacy/suppliers/export',
    );
  });

  it('someone who may write sees Add, Upload (to the upload page) and Download', () => {
    renderScreen();
    expect(screen.getByRole('button', { name: copy.add })).toBeTruthy();
    expect(screen.getByRole('link', { name: copy.upload }).getAttribute('href')).toBe(
      '/app/settings/upload-lists',
    );
    expect(screen.getByRole('link', { name: copy.download })).toBeTruthy();
  });

  it('the status filter and the search are sent to the API', async () => {
    renderScreen();
    listMock.mockResolvedValue({ ok: true, data: response([old]) });
    const group = screen.getByRole('group', { name: copy.statusLabel });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([copy.status['']!, copy.status.true!, copy.status.false!]);
    fireEvent.click(within(group).getByRole('button', { name: copy.status.false! }));
    await waitFor(() => expect(listMock).toHaveBeenCalledWith({ q: '', active: 'false', page: 1 }));
    expect(await screen.findByText('Old Traders')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: copy.searchLabel }), {
      target: { value: 'old' },
    });
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith({ q: 'old', active: 'false', page: 1 }),
    );
  });

  it('says so when it could not load, and when nothing matches', async () => {
    render(<SuppliersScreen initial={null} initialErrorCode="UNAVAILABLE" canWrite />);
    expect(screen.getByRole('alert')).toBeTruthy();
    listMock.mockResolvedValue({ ok: true, data: response([]) });
    fireEvent.click(screen.getByRole('button', { name: staffCopy.states.retry }));
    expect(await screen.findByText(copy.emptyAll)).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: copy.searchLabel }), {
      target: { value: 'zzz' },
    });
    expect(await screen.findByText(copy.empty)).toBeTruthy();
  });

  it('the help block is closed at first and opens with the supplier words', () => {
    renderScreen();
    expect(screen.queryByText(copy.help.what)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(staffCopy.settings.help.show) }));
    expect(screen.getByText(copy.help.what)).toBeTruthy();
  });

  describe('Add', () => {
    it('sends every field trimmed, a blank optional field as none, and reloads', async () => {
      renderScreen();
      createMock.mockResolvedValue({ ok: true, data: row() });
      listMock.mockResolvedValue({ ok: true, data: response([row()]) });
      fireEvent.click(screen.getByRole('button', { name: copy.add }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(copy.labels.code), {
        target: { value: ' NEW1 ' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.name), {
        target: { value: ' Zeta ' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.phone), {
        target: { value: '12345' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.gstin, { exact: false }), {
        target: { value: 'any text' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() =>
        expect(createMock).toHaveBeenCalledWith({
          code: 'NEW1',
          name: 'Zeta',
          contactPerson: null,
          phone: '12345',
          email: null,
          address: null,
          gstin: 'any text',
          drugLicenceNo: null,
          active: true,
        }),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(await screen.findByText(copy.added)).toBeTruthy();
      await waitFor(() => expect(listMock).toHaveBeenCalled());
    });

    it('shows the plain reason when the code is used or the email is bad, and keeps the dialog open', async () => {
      renderScreen();
      createMock.mockResolvedValueOnce({
        ok: false,
        status: 409,
        code: 'PHARMACY_CONFLICT',
        reason: 'CODE_USED',
      });
      fireEvent.click(screen.getByRole('button', { name: copy.add }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(copy.labels.code), {
        target: { value: 'SUP001' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.name), {
        target: { value: 'Dup' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      expect(await within(dialog).findByText(copy.errors.conflicts.CODE_USED!)).toBeTruthy();
      createMock.mockResolvedValueOnce({
        ok: false,
        status: 400,
        code: 'PHARMACY_INVALID',
        field: 'email',
        reason: 'EMAIL_INVALID',
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      expect(await within(dialog).findByText(copy.errors.reasons.EMAIL_INVALID!)).toBeTruthy();
      expect(screen.getByRole('dialog')).toBeTruthy();
    });
  });

  describe('Edit', () => {
    it('the code is shown and cannot be typed over, Save sends the fields without a code, a double click saves once', async () => {
      renderScreen();
      let finish: (v: unknown) => void = () => undefined;
      updateMock.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      listMock.mockResolvedValue({ ok: true, data: response([row()]) });
      fireEvent.click(screen.getByRole('button', { name: `Acme Distributors: ${copy.edit}` }));
      const dialog = screen.getByRole('dialog');
      const code = within(dialog).getByLabelText(copy.labels.code) as HTMLInputElement;
      expect(code.value).toBe('SUP001');
      expect(code.disabled).toBe(true);
      fireEvent.change(within(dialog).getByLabelText(copy.labels.name), {
        target: { value: 'Acme Ltd' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      fireEvent.click(within(dialog).getByRole('button', { name: copy.saving }));
      finish({ ok: true, data: row({ name: 'Acme Ltd' }) });
      await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
      const [id, body] = updateMock.mock.calls[0] as [string, Record<string, unknown>];
      expect(id).toBe('s-acme');
      expect(body).not.toHaveProperty('code');
      expect(body).toMatchObject({ name: 'Acme Ltd', phone: '+91 98765 43210', active: true });
      expect(await screen.findByText(copy.saved)).toBeTruthy();
    });

    it('clearing a field sends none, and switching a supplier off sends active false', async () => {
      renderScreen();
      updateMock.mockResolvedValue({ ok: true, data: row({ active: false }) });
      listMock.mockResolvedValue({ ok: true, data: response([row({ active: false })]) });
      fireEvent.click(screen.getByRole('button', { name: `Acme Distributors: ${copy.edit}` }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(copy.labels.phone), {
        target: { value: '  ' },
      });
      fireEvent.click(within(dialog).getByLabelText(new RegExp(`^${copy.labels.active}`)));
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() =>
        expect(updateMock).toHaveBeenCalledWith(
          's-acme',
          expect.objectContaining({ phone: null, active: false }),
        ),
      );
    });

    it('a supplier that is gone says so', async () => {
      renderScreen();
      updateMock.mockResolvedValue({ ok: false, status: 404, code: 'PHARMACY_NOT_FOUND' });
      fireEvent.click(screen.getByRole('button', { name: `Acme Distributors: ${copy.edit}` }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: copy.save }));
      expect(await screen.findByText(copy.errors.notFound)).toBeTruthy();
    });
  });
});
