import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MedicinesScreen } from '@/components/pharmacy/medicines-screen';
import { staffCopy } from '@/config/staff-copy';
import type { MedicineRow, MedicinesResponse } from '@/lib/pharmacy/types';

const listMock = jest.fn();
const createMock = jest.fn();
const updateMock = jest.fn();
const branchMock = jest.fn();
jest.mock('@/lib/pharmacy/client', () => ({
  listMedicines: (...a: unknown[]) => listMock(...a),
  createMedicine: (...a: unknown[]) => createMock(...a),
  updateMedicine: (...a: unknown[]) => updateMock(...a),
  setMedicineBranch: (...a: unknown[]) => branchMock(...a),
}));

const copy = staffCopy.pharmacy.medicines;

const row = (over: Partial<MedicineRow> = {}): MedicineRow => ({
  id: 'm-pcm',
  code: 'PCM500',
  name: 'Paracetamol 500',
  composition: 'Paracetamol',
  form: 'Tablet',
  active: true,
  strength: '500 mg',
  unit: 'TABLET',
  unitsPerPack: 10,
  packsPerBox: 10,
  packUnit: 'STRIP',
  canBeSoldLoose: true,
  manufacturer: 'Acme',
  schedule: 'NONE',
  hsnCode: null,
  gstRateBp: 500,
  expiryStopMonths: null,
  reorderLevel: 50,
  disabledBranchIds: [],
  ...over,
});
const narcotic = row({
  id: 'm-mor',
  code: 'MOR10',
  name: 'Morphine 10',
  strength: '10 mg',
  form: 'Injection',
  reorderLevel: 5,
  schedule: 'NARCOTIC',
  active: false,
  unit: 'AMPOULE',
  unitsPerPack: 5,
  packsPerBox: null,
  packUnit: 'PACK',
  canBeSoldLoose: false,
  disabledBranchIds: ['b-west'],
});
const response = (
  items: MedicineRow[],
  over: Partial<MedicinesResponse> = {},
): MedicinesResponse => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 25,
  units: ['TABLET', 'AMPOULE', 'FUTUREUNIT'],
  packUnits: ['STRIP', 'PACK', 'FUTUREPACK'],
  schedules: ['NONE', 'H', 'H1', 'NARCOTIC'],
  branches: [
    { id: 'b-main', code: 'MAIN', name: 'Main branch', canEdit: true },
    { id: 'b-west', code: 'WEST', name: 'West branch', canEdit: false },
  ],
  ...over,
});

const renderScreen = (items = [row(), narcotic], canWrite = true) =>
  render(
    <MedicinesScreen
      initial={response(items)}
      initialErrorCode={null}
      canWrite={canWrite}
      activeBranchId="b-main"
    />,
  );

beforeEach(() => {
  listMock.mockReset();
  createMock.mockReset();
  updateMock.mockReset();
  branchMock.mockReset();
});

describe('MedicinesScreen', () => {
  it('lists the medicines with the words of the copy file (unit, pack, schedule, reorder level, status)', () => {
    renderScreen();
    const table = screen.getByRole('table', { name: copy.title });
    expect(within(table).getByText('Paracetamol 500')).toBeTruthy();
    expect(within(table).getByText(/PCM500 · Paracetamol/)).toBeTruthy();
    expect(within(table).getByText('500 mg · Tablet')).toBeTruthy();
    expect(within(table).getByText(copy.units.TABLET!)).toBeTruthy();
    expect(
      within(table).getByText(
        `${copy.packLine.replace('{pack}', copy.packUnits.STRIP!).replace('{n}', '10')} · ${copy.boxLine.replace('{n}', '10')} · ${copy.soldLoose}`,
      ),
    ).toBeTruthy();
    expect(
      within(table).getByText(
        copy.packLine.replace('{pack}', copy.packUnits.PACK!).replace('{n}', '5'),
      ),
    ).toBeTruthy();
    expect(within(table).getByText(copy.schedules.NARCOTIC!)).toBeTruthy();
    expect(within(table).getByText('50')).toBeTruthy();
    expect(within(table).getByText(copy.statusActive)).toBeTruthy();
    expect(within(table).getByText(copy.statusInactive)).toBeTruthy();
    expect(within(table).getByText(copy.branchesOff.replace('{n}', '1'))).toBeTruthy();
  });

  it('someone who may only read sees the list and Download, with no Add, Edit or Upload', () => {
    renderScreen([row()], false);
    expect(screen.queryByRole('button', { name: copy.add })).toBeNull();
    expect(screen.queryByRole('button', { name: new RegExp(copy.edit) })).toBeNull();
    expect(screen.queryByRole('link', { name: copy.upload })).toBeNull();
    expect(screen.getByRole('link', { name: copy.download }).getAttribute('href')).toBe(
      '/api/staff/pharmacy/medicines/export',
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

  it('the status filter asks the API for the chosen one', async () => {
    renderScreen();
    listMock.mockResolvedValue({ ok: true, data: response([narcotic]) });
    const group = screen.getByRole('group', { name: copy.statusLabel });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([copy.status['']!, copy.status.true!, copy.status.false!]);
    fireEvent.click(within(group).getByRole('button', { name: copy.status.false! }));
    await waitFor(() =>
      expect(listMock).toHaveBeenCalledWith({
        q: '',
        active: 'false',
        schedule: '',
        branchEnabled: '',
        branchId: 'b-main',
        page: 1,
      }),
    );
    await waitFor(() => expect(screen.queryByText('Paracetamol 500')).toBeNull());
    expect(await screen.findByText('Morphine 10')).toBeTruthy();
  });

  it('search and the schedule filter are sent to the API', async () => {
    renderScreen();
    listMock.mockResolvedValue({ ok: true, data: response([row()]) });
    fireEvent.change(screen.getByRole('searchbox', { name: copy.searchLabel }), {
      target: { value: 'para' },
    });
    await waitFor(() =>
      expect(listMock).toHaveBeenCalledWith(expect.objectContaining({ q: 'para' })),
    );
    fireEvent.change(screen.getByLabelText(copy.scheduleLabel), { target: { value: 'H1' } });
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'para', schedule: 'H1' }),
      ),
    );
  });

  it('the branch filter asks for a branch only when you choose Available or Switched off', async () => {
    renderScreen();
    expect(screen.queryByLabelText(copy.branchPickLabel)).toBeNull();
    listMock.mockResolvedValue({ ok: true, data: response([narcotic]) });
    fireEvent.change(screen.getByLabelText(copy.branchFilterLabel), { target: { value: 'no' } });
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ branchEnabled: 'no', branchId: 'b-main' }),
      ),
    );
    fireEvent.change(await screen.findByLabelText(copy.branchPickLabel), {
      target: { value: 'b-west' },
    });
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ branchEnabled: 'no', branchId: 'b-west' }),
      ),
    );
  });

  it('says so when it could not load, and when nothing matches', async () => {
    render(
      <MedicinesScreen
        initial={null}
        initialErrorCode="UNAVAILABLE"
        canWrite
        activeBranchId="b-main"
      />,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    listMock.mockResolvedValue({ ok: true, data: response([]) });
    fireEvent.click(screen.getByRole('button', { name: staffCopy.states.retry }));
    expect(await screen.findByText(copy.emptyAll)).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: copy.searchLabel }), {
      target: { value: 'zzz' },
    });
    expect(await screen.findByText(copy.empty)).toBeTruthy();
  });

  it('the help block is closed at first and opens with the pharmacy words', () => {
    renderScreen();
    expect(screen.queryByText(copy.help.what)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(staffCopy.settings.help.show) }));
    expect(screen.getByText(copy.help.what)).toBeTruthy();
    expect(screen.getByText(copy.help.steps[0]!)).toBeTruthy();
  });

  describe('Add', () => {
    it('offers the units and schedules the API sent (a unit with no words shows its code) and sends every field', async () => {
      renderScreen();
      createMock.mockResolvedValue({ ok: true, data: row() });
      listMock.mockResolvedValue({ ok: true, data: response([row()]) });
      fireEvent.click(screen.getByRole('button', { name: copy.add }));
      const dialog = screen.getByRole('dialog');
      const unit = within(dialog).getByLabelText(copy.labels.unit) as HTMLSelectElement;
      expect([...unit.options].map((o) => o.textContent)).toEqual([
        copy.unitChoose,
        copy.units.TABLET,
        copy.units.AMPOULE,
        'FUTUREUNIT',
      ]);
      // adding shows no branch switches yet
      expect(within(dialog).queryByText(copy.branchesTitle)).toBeNull();
      fireEvent.change(within(dialog).getByLabelText(copy.labels.code), {
        target: { value: ' NEW1 ' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.name), {
        target: { value: ' Cetirizine ' },
      });
      fireEvent.change(unit, { target: { value: 'TABLET' } });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.unitsPerPack), {
        target: { value: '15' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.schedule), {
        target: { value: 'H' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.reorderLevel), {
        target: { value: '30' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() =>
        expect(createMock).toHaveBeenCalledWith({
          code: 'NEW1',
          name: 'Cetirizine',
          composition: null,
          form: null,
          strength: null,
          unit: 'TABLET',
          unitsPerPack: 15,
          packsPerBox: null,
          packUnit: null,
          canBeSoldLoose: true,
          manufacturer: null,
          schedule: 'H',
          hsnCode: null,
          gstRateBp: null,
          expiryStopMonths: null,
          reorderLevel: 30,
          active: true,
        }),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(await screen.findByText(copy.added)).toBeTruthy();
      await waitFor(() => expect(listMock).toHaveBeenCalled());
    });

    it('sends the GST percent as basis points and the expiry stop months', async () => {
      renderScreen();
      createMock.mockResolvedValue({ ok: true, data: { id: 'x' } });
      fireEvent.click(screen.getByRole('button', { name: copy.add }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(copy.labels.code), {
        target: { value: 'GST1' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.name), {
        target: { value: 'Vitamin C' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.gstPercent), {
        target: { value: '12.5' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.expiryStopMonths), {
        target: { value: '0' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() =>
        expect(createMock).toHaveBeenCalledWith(
          expect.objectContaining({ gstRateBp: 1250, expiryStopMonths: 0 }),
        ),
      );
    });

    it('shows a missing GST rate as a warning and 0 as a real rate', () => {
      renderScreen([
        row({ gstRateBp: null }),
        row({ id: 'm-zero', code: 'Z0', name: 'Saline', gstRateBp: 0 }),
      ]);
      expect(screen.getByText(copy.gstNotSet)).toBeTruthy();
      expect(screen.getByTestId('pb-gst-cell').textContent).toBe('0%');
    });

    it('shows the plain reason when the code is already used, and keeps the dialog open', async () => {
      renderScreen();
      createMock.mockResolvedValue({
        ok: false,
        status: 409,
        code: 'PHARMACY_CONFLICT',
        reason: 'CODE_USED',
      });
      fireEvent.click(screen.getByRole('button', { name: copy.add }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(copy.labels.code), {
        target: { value: 'PCM500' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.name), {
        target: { value: 'Dup' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      expect(await within(dialog).findByText(copy.errors.conflicts.CODE_USED!)).toBeTruthy();
      expect(screen.getByRole('dialog')).toBeTruthy();
    });

    it('a pack size that is not a whole number is refused by the API and explained', async () => {
      renderScreen();
      createMock.mockResolvedValue({
        ok: false,
        status: 400,
        code: 'PHARMACY_INVALID',
        field: 'unitsPerPack',
        reason: 'OUT_OF_RANGE',
      });
      fireEvent.click(screen.getByRole('button', { name: copy.add }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(copy.labels.code), {
        target: { value: 'X1' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.name), { target: { value: 'X' } });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.unitsPerPack), {
        target: { value: '1.5' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() =>
        expect(createMock).toHaveBeenCalledWith(expect.objectContaining({ unitsPerPack: -1 })),
      );
      expect(await within(dialog).findByText(copy.errors.reasons.OUT_OF_RANGE!)).toBeTruthy();
    });
  });

  describe('Pack structure', () => {
    const open = () => {
      renderScreen();
      fireEvent.click(screen.getByRole('button', { name: copy.add }));
      return screen.getByRole('dialog');
    };
    const loose = (dialog: HTMLElement) =>
      within(dialog).getByLabelText(
        new RegExp(`^${copy.labels.canBeSoldLoose}`),
      ) as HTMLInputElement;

    it('offers the pack names the API sent (a name with no words shows its code) and the box level', () => {
      const dialog = open();
      const pack = within(dialog).getByLabelText(copy.labels.packUnit) as HTMLSelectElement;
      expect([...pack.options].map((o) => o.textContent)).toEqual([
        copy.unitChoose,
        copy.packUnits.STRIP,
        copy.packUnits.PACK,
        'FUTUREPACK',
      ]);
      expect(within(dialog).getByLabelText(copy.labels.packsPerBox)).toBeTruthy();
    });

    it('Sold loose follows the units per pack until the person touches it, and is off for a single unit', () => {
      const dialog = open();
      expect(loose(dialog).checked).toBe(false);
      expect(loose(dialog).disabled).toBe(true);
      fireEvent.change(within(dialog).getByLabelText(copy.labels.unitsPerPack), {
        target: { value: '10' },
      });
      expect(loose(dialog).disabled).toBe(false);
      expect(loose(dialog).checked).toBe(true);
      fireEvent.click(loose(dialog));
      expect(loose(dialog).checked).toBe(false);
      // touched: it no longer follows
      fireEvent.change(within(dialog).getByLabelText(copy.labels.unitsPerPack), {
        target: { value: '12' },
      });
      expect(loose(dialog).checked).toBe(false);
      // back to one unit: off and disabled again
      fireEvent.change(within(dialog).getByLabelText(copy.labels.unitsPerPack), {
        target: { value: '1' },
      });
      expect(loose(dialog).disabled).toBe(true);
    });

    it('sends the three levels: 15 per strip, 10 strips per box, loose', async () => {
      const dialog = open();
      createMock.mockResolvedValue({ ok: true, data: row() });
      listMock.mockResolvedValue({ ok: true, data: response([row()]) });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.code), {
        target: { value: 'BOX1' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.name), {
        target: { value: 'Boxed' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.unitsPerPack), {
        target: { value: '15' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.packUnit), {
        target: { value: 'STRIP' },
      });
      fireEvent.change(within(dialog).getByLabelText(copy.labels.packsPerBox), {
        target: { value: '10' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() =>
        expect(createMock).toHaveBeenCalledWith(
          expect.objectContaining({
            unitsPerPack: 15,
            packUnit: 'STRIP',
            packsPerBox: 10,
            canBeSoldLoose: true,
          }),
        ),
      );
    });

    it('explains a refused structure change (the medicine already has stock)', async () => {
      renderScreen();
      updateMock.mockResolvedValue({
        ok: false,
        status: 409,
        code: 'PHARMACY_CONFLICT',
        reason: 'PACK_STRUCTURE_LOCKED',
      });
      fireEvent.click(screen.getByRole('button', { name: `Paracetamol 500: ${copy.edit}` }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: copy.save }));
      expect(await screen.findByText(copy.errors.conflicts.PACK_STRUCTURE_LOCKED!)).toBeTruthy();
    });
  });

  describe('Edit', () => {
    it('the code is shown and cannot be typed over, Save sends the fields without a code, a double click saves once', async () => {
      renderScreen();
      let finish: (v: unknown) => void = () => undefined;
      updateMock.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      listMock.mockResolvedValue({ ok: true, data: response([row()]) });
      fireEvent.click(screen.getByRole('button', { name: `Paracetamol 500: ${copy.edit}` }));
      const dialog = screen.getByRole('dialog');
      const code = within(dialog).getByLabelText(copy.labels.code) as HTMLInputElement;
      expect(code.value).toBe('PCM500');
      expect(code.disabled).toBe(true);
      fireEvent.change(within(dialog).getByLabelText(copy.labels.name), {
        target: { value: 'Paracetamol 650' },
      });
      const save = within(dialog).getByRole('button', { name: copy.save });
      fireEvent.click(save);
      fireEvent.click(within(dialog).getByRole('button', { name: copy.saving }));
      finish({ ok: true, data: row({ name: 'Paracetamol 650' }) });
      await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
      const [id, body] = updateMock.mock.calls[0] as [string, Record<string, unknown>];
      expect(id).toBe('m-pcm');
      expect(body).not.toHaveProperty('code');
      expect(body).toMatchObject({
        name: 'Paracetamol 650',
        unitsPerPack: 10,
        unit: 'TABLET',
        active: true,
      });
      expect(await screen.findByText(copy.saved)).toBeTruthy();
    });

    it('switching a medicine off sends active false', async () => {
      renderScreen();
      updateMock.mockResolvedValue({ ok: true, data: row({ active: false }) });
      listMock.mockResolvedValue({ ok: true, data: response([row({ active: false })]) });
      fireEvent.click(screen.getByRole('button', { name: `Paracetamol 500: ${copy.edit}` }));
      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByLabelText(new RegExp(`^${copy.labels.active}`)));
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() =>
        expect(updateMock).toHaveBeenCalledWith(
          'm-pcm',
          expect.objectContaining({ active: false }),
        ),
      );
    });

    it('lists the branches with the switches; a branch you do not work in is disabled', () => {
      renderScreen([narcotic]);
      fireEvent.click(screen.getByRole('button', { name: `Morphine 10: ${copy.edit}` }));
      const dialog = screen.getByRole('dialog');
      const main = within(dialog).getByLabelText(
        copy.branchOn.replace('{name}', 'Main branch'),
      ) as HTMLInputElement;
      const west = within(dialog).getByLabelText(
        copy.branchOn.replace('{name}', 'West branch'),
      ) as HTMLInputElement;
      expect(main.checked).toBe(true);
      expect(main.disabled).toBe(false);
      expect(west.checked).toBe(false);
      expect(west.disabled).toBe(true);
    });

    it('a branch switch is saved at once and the dialog shows the new state', async () => {
      renderScreen([row()]);
      branchMock.mockResolvedValue({ ok: true, data: row({ disabledBranchIds: ['b-main'] }) });
      listMock.mockResolvedValue({
        ok: true,
        data: response([row({ disabledBranchIds: ['b-main'] })]),
      });
      fireEvent.click(screen.getByRole('button', { name: `Paracetamol 500: ${copy.edit}` }));
      const dialog = screen.getByRole('dialog');
      const main = within(dialog).getByLabelText(copy.branchOn.replace('{name}', 'Main branch'));
      fireEvent.click(main);
      await waitFor(() => expect(branchMock).toHaveBeenCalledWith('m-pcm', 'b-main', false));
      await waitFor(() =>
        expect(
          (
            within(screen.getByRole('dialog')).getByLabelText(
              copy.branchOn.replace('{name}', 'Main branch'),
            ) as HTMLInputElement
          ).checked,
        ).toBe(false),
      );
    });

    it('a refused branch switch says why and leaves the box as it was', async () => {
      renderScreen([row()]);
      branchMock.mockResolvedValue({
        ok: false,
        status: 403,
        code: 'PHARMACY_FORBIDDEN',
        reason: 'BRANCH_NOT_ALLOWED',
      });
      fireEvent.click(screen.getByRole('button', { name: `Paracetamol 500: ${copy.edit}` }));
      const dialog = screen.getByRole('dialog');
      fireEvent.click(
        within(dialog).getByLabelText(copy.branchOn.replace('{name}', 'Main branch')),
      );
      expect(await within(dialog).findByText(copy.errors.forbiddenBranch)).toBeTruthy();
      expect(
        (
          within(dialog).getByLabelText(
            copy.branchOn.replace('{name}', 'Main branch'),
          ) as HTMLInputElement
        ).checked,
      ).toBe(true);
    });

    it('a medicine that is gone says so', async () => {
      renderScreen();
      updateMock.mockResolvedValue({ ok: false, status: 404, code: 'PHARMACY_NOT_FOUND' });
      fireEvent.click(screen.getByRole('button', { name: `Paracetamol 500: ${copy.edit}` }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: copy.save }));
      expect(await screen.findByText(copy.errors.notFound)).toBeTruthy();
    });
  });
});
