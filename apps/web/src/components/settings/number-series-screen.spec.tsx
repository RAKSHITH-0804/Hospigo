import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NumberSeriesScreen } from '@/components/settings/number-series-screen';
import { staffCopy } from '@/config/staff-copy';
import { banner, lineOf } from '@/test/form-errors';
import type { SeriesResponse, SeriesRow } from '@/lib/masters/types';

const listMock = jest.fn();
const changeMock = jest.fn();
const startMock = jest.fn();
jest.mock('@/lib/masters/client', () => ({
  listNumberSeries: (...a: unknown[]) => listMock(...a),
  changeNumberSeries: (...a: unknown[]) => changeMock(...a),
  raiseStartNumber: (...a: unknown[]) => startMock(...a),
}));

const copy = staffCopy.masters.numberSeries;
const errors = staffCopy.masters.errors;

const bill = (over: Partial<SeriesRow> = {}): SeriesRow => ({
  series: 'BILL',
  configured: true,
  editable: true,
  prefix: 'B',
  separator: '/',
  fyStyle: 'SHORT',
  width: 5,
  resetRule: 'FINANCIAL_YEAR',
  fyStartMonth: 4,
  locked: false,
  lastNumber: '0',
  next: 'B2627/00001',
  ...over,
});
const receipt = bill({ series: 'RECEIPT', prefix: 'R', next: 'R2627/00001' });
const refund: SeriesRow = {
  ...bill({ series: 'REFUND' }),
  configured: false,
  editable: false,
  next: '',
};

const ip = (over: Partial<SeriesRow> = {}): SeriesRow => ({
  series: 'IP_ADMISSION',
  configured: true,
  editable: false,
  prefix: '',
  separator: '/',
  fyStyle: 'SHORT',
  width: 4,
  resetRule: 'CALENDAR_YEAR',
  fyStartMonth: 1,
  locked: false,
  lastNumber: '0',
  next: '2026/0001',
  ...over,
});

const data = (items: SeriesRow[] = [bill(), receipt, refund]): SeriesResponse => ({
  items,
  today: '2026-11-24',
});
const renderScreen = (items?: SeriesRow[]) =>
  render(<NumberSeriesScreen initial={data(items)} initialErrorCode={null} />);

beforeEach(() => {
  for (const m of [listMock, changeMock, startMock]) m.mockReset();
});

describe('NumberSeriesScreen', () => {
  it('shows each series with its next number, the count rule and what is not set up', () => {
    renderScreen();
    const billCard = screen.getByRole('listitem', { name: copy.names.BILL });
    expect(within(billCard).getByText('B2627/00001')).toBeTruthy();
    expect(within(billCard).getByText(copy.resetYear.replace('{month}', 'April'))).toBeTruthy();
    expect(
      within(screen.getByRole('listitem', { name: copy.names.REFUND })).getByText(
        copy.notConfigured,
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: `${copy.names.REFUND}: ${copy.changeFormat}` }),
    ).toBeNull();
  });

  it('says so when it could not load and offers to try again', async () => {
    render(<NumberSeriesScreen initial={null} initialErrorCode="FORBIDDEN" />);
    expect(screen.getByRole('alert')).toBeTruthy();
    listMock.mockResolvedValue({ ok: true, data: data() });
    fireEvent.click(screen.getByRole('button', { name: copy.retry }));
    expect(await screen.findByText('B2627/00001')).toBeTruthy();
  });

  it('a locked series says so, and a series of another shape has no Change format button', () => {
    renderScreen([
      bill({ locked: true, lastNumber: '41', next: 'B2627/00042' }),
      bill({ series: 'RECEIPT', editable: false, prefix: '' }),
      refund,
    ]);
    expect(screen.getByText(copy.lockedNote)).toBeTruthy();
    expect(screen.getByText(copy.customNote)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: `${copy.names.RECEIPT}: ${copy.changeFormat}` }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: `${copy.names.RECEIPT}: ${copy.setStart}` }),
    ).toBeTruthy();
  });

  it('Change format shows a live preview while typing and sends only what changed', async () => {
    changeMock.mockResolvedValue({
      ok: true,
      data: bill({ prefix: 'INV', width: 6, next: 'INV2627/000001' }),
    });
    renderScreen();
    fireEvent.click(
      screen.getByRole('button', { name: `${copy.names.BILL}: ${copy.changeFormat}` }),
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('status').textContent).toContain('B2627/00001');
    fireEvent.change(within(dialog).getByLabelText(copy.prefixLabel), { target: { value: 'INV' } });
    fireEvent.change(within(dialog).getByLabelText(copy.widthLabel), { target: { value: '6' } });
    expect(within(dialog).getByRole('status').textContent).toContain('INV2627/000001');
    fireEvent.change(within(dialog).getByLabelText(copy.fyStyleLabel), {
      target: { value: 'LONG' },
    });
    expect(within(dialog).getByRole('status').textContent).toContain('INV2026-27/000001');
    fireEvent.change(within(dialog).getByLabelText(copy.fyStyleLabel), {
      target: { value: 'SHORT' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
    await waitFor(() => expect(changeMock).toHaveBeenCalledTimes(1));
    expect(changeMock).toHaveBeenCalledWith('BILL', { prefix: 'INV', width: 6 });
    expect(await screen.findByText(copy.saved)).toBeTruthy();
    expect(screen.getByText('INV2627/000001')).toBeTruthy();
  });

  it('the preview follows the financial year start when the series is not locked', () => {
    renderScreen();
    fireEvent.click(
      screen.getByRole('button', { name: `${copy.names.BILL}: ${copy.changeFormat}` }),
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(copy.monthLabel), { target: { value: '12' } });
    expect(within(dialog).getByRole('status').textContent).toContain('B2526/00001');
  });

  it('once numbers exist the count rule and the year start cannot be changed, and the preview continues the count', () => {
    renderScreen([bill({ locked: true, lastNumber: '41', next: 'B2627/00042' }), receipt, refund]);
    fireEvent.click(
      screen.getByRole('button', { name: `${copy.names.BILL}: ${copy.changeFormat}` }),
    );
    const dialog = screen.getByRole('dialog');
    expect((within(dialog).getByLabelText(copy.resetLabel) as HTMLSelectElement).disabled).toBe(
      true,
    );
    expect((within(dialog).getByLabelText(copy.monthLabel) as HTMLSelectElement).disabled).toBe(
      true,
    );
    expect(within(dialog).getByText(copy.lockedHint)).toBeTruthy();
    expect(within(dialog).getByRole('status').textContent).toContain('B2627/00042');
  });

  it('closing without a change sends nothing; a refusal is shown inside the pop-up', async () => {
    renderScreen();
    fireEvent.click(
      screen.getByRole('button', { name: `${copy.names.BILL}: ${copy.changeFormat}` }),
    );
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: copy.save }));
    expect(changeMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    changeMock.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'MASTER_CONFLICT',
      reason: 'NUMBER_EXISTS',
    });
    fireEvent.click(
      screen.getByRole('button', { name: `${copy.names.BILL}: ${copy.changeFormat}` }),
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(copy.prefixLabel), { target: { value: 'X' } });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      errors.conflicts.NUMBER_EXISTS,
    );
  });

  it('Set start number previews the number it will give, needs a whole number and sends it with the reason', async () => {
    startMock.mockResolvedValue({
      ok: true,
      data: bill({ locked: true, lastNumber: '999', next: 'B2627/01000' }),
    });
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: `${copy.names.BILL}: ${copy.setStart}` }));
    const dialog = screen.getByRole('dialog', {
      name: copy.startTitle.replace('{name}', copy.names.BILL ?? ''),
    });
    fireEvent.change(within(dialog).getByLabelText(copy.startLabel), { target: { value: 'abc' } });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.saveStart }));
    expect(banner(dialog)).toBe(copy.startInvalid);
    // the empty reason is marked in the same go; the first bad box takes the focus
    const start = within(dialog).getByLabelText(copy.startLabel);
    expect(lineOf(start)).toBe(copy.fieldErrors.startWhole);
    expect(lineOf(within(dialog).getByLabelText(copy.reasonLabel))).toBe(copy.fieldErrors.reason);
    expect(document.activeElement).toBe(start);
    expect(startMock).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(copy.startLabel), { target: { value: '1000' } });
    expect(within(dialog).getByRole('status').textContent).toContain('B2627/01000');
    fireEvent.change(within(dialog).getByLabelText(copy.reasonLabel), {
      target: { value: 'Paper book' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.saveStart }));
    await waitFor(() =>
      expect(startMock).toHaveBeenCalledWith('BILL', { startNumber: 1000, reason: 'Paper book' }),
    );
    expect(await screen.findByText(copy.startSaved)).toBeTruthy();
    expect(screen.getByText('B2627/01000')).toBeTruthy();
  });

  it('a start number that lowers the count is refused in plain words', async () => {
    startMock.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'MASTER_CONFLICT',
      reason: 'NOT_RAISING',
    });
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: `${copy.names.BILL}: ${copy.setStart}` }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(copy.startLabel), { target: { value: '5' } });
    fireEvent.change(within(dialog).getByLabelText(copy.reasonLabel), { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.saveStart }));
    await waitFor(() => expect(banner(dialog)).toBe(errors.conflicts.NOT_RAISING));
    expect(lineOf(within(dialog).getByLabelText(copy.startLabel))).toBe(
      copy.fieldErrors.startHigher,
    );
  });

  it('an empty or half-typed start number is marked, never a crash', () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: `${copy.names.BILL}: ${copy.setStart}` }));
    const dialog = screen.getByRole('dialog');
    const start = within(dialog).getByLabelText(copy.startLabel);
    const save = () =>
      fireEvent.click(within(dialog).getByRole('button', { name: copy.saveStart }));
    save();
    expect(lineOf(start)).toBe(copy.fieldErrors.startNeeded);
    for (const typed of ['1.0', '5.', '1e3', '-2', '0']) {
      fireEvent.change(start, { target: { value: typed } });
      expect(within(dialog).queryByRole('status')).toBeNull();
      save();
      expect(lineOf(start)).toBe(copy.fieldErrors.startWhole);
    }
    expect(startMock).not.toHaveBeenCalled();
  });

  describe('the IP numbers row', () => {
    const card = () => screen.getByRole('listitem', { name: copy.names.IP_ADMISSION });
    const changeName = `${copy.names.IP_ADMISSION}: ${copy.ipChange}`;

    it('is shown only when the API sends it, with its count rule and no format change', () => {
      renderScreen();
      expect(screen.queryByRole('listitem', { name: copy.names.IP_ADMISSION })).toBeNull();
    });

    it('shows the next number, offers the count rule and the start number, never a format change', () => {
      renderScreen([bill(), ip()]);
      expect(within(card()).getByText('2026/0001')).toBeTruthy();
      expect(within(card()).getByText(copy.ipResetCalendar)).toBeTruthy();
      expect(within(card()).getByText(copy.ipHint)).toBeTruthy();
      expect(within(card()).queryByText(copy.customNote)).toBeNull();
      expect(
        within(card()).queryByRole('button', {
          name: `${copy.names.IP_ADMISSION}: ${copy.changeFormat}`,
        }),
      ).toBeNull();
      expect(within(card()).getByRole('button', { name: changeName })).toBeTruthy();
    });

    it('sends the chosen count rule, and nothing when it is left as it was', async () => {
      changeMock.mockResolvedValue({
        ok: true,
        data: ip({ resetRule: 'FINANCIAL_YEAR', fyStartMonth: 4 }),
      });
      renderScreen([bill(), ip()]);
      fireEvent.click(screen.getByRole('button', { name: changeName }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: copy.save }));
      expect(changeMock).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: changeName }));
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText(copy.ipLockHint)).toBeTruthy();
      fireEvent.change(within(dialog).getByLabelText(copy.resetLabel), {
        target: { value: 'FINANCIAL_YEAR' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() =>
        expect(changeMock).toHaveBeenCalledWith('IP_ADMISSION', { resetRule: 'FINANCIAL_YEAR' }),
      );
      expect(await screen.findByText(copy.ipSaved)).toBeTruthy();
      expect(within(card()).getByText(copy.ipResetFinancial)).toBeTruthy();
    });

    it('once a number exists the count rule cannot be changed', () => {
      renderScreen([bill(), ip({ locked: true, lastNumber: '408', next: '2026/0409' })]);
      expect(within(card()).getByText(copy.ipLockedNote)).toBeTruthy();
      expect(screen.queryByRole('button', { name: changeName })).toBeNull();
    });

    it('previews the start number as year, slash and at least four digits', () => {
      renderScreen([bill(), ip()]);
      fireEvent.click(
        screen.getByRole('button', { name: `${copy.names.IP_ADMISSION}: ${copy.setStart}` }),
      );
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText(copy.ipStartWarning)).toBeTruthy();
      const preview = () => within(dialog).getByRole('status').textContent;
      fireEvent.change(within(dialog).getByLabelText(copy.startLabel), {
        target: { value: '409' },
      });
      expect(preview()).toContain('2026/0409');
      fireEvent.change(within(dialog).getByLabelText(copy.startLabel), {
        target: { value: '12000' },
      });
      expect(preview()).toContain('2026/12000');
    });

    it('the preview year follows a count that starts on 1 April', () => {
      render(
        <NumberSeriesScreen
          initial={{
            items: [ip({ resetRule: 'FINANCIAL_YEAR', fyStartMonth: 4 })],
            today: '2027-02-10',
          }}
          initialErrorCode={null}
        />,
      );
      fireEvent.click(
        screen.getByRole('button', { name: `${copy.names.IP_ADMISSION}: ${copy.setStart}` }),
      );
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(copy.startLabel), { target: { value: '7' } });
      expect(within(dialog).getByRole('status').textContent).toContain('2026/0007');
    });
  });
});
