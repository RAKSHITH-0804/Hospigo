import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { TestsScreen } from '@/components/settings/tests-screen';
import { staffCopy } from '@/config/staff-copy';
import type { SuggestionRow, TestRow, TestsResponse } from '@/lib/test-categories/types';

const listMock = jest.fn();
const changeMock = jest.fn();
const suggestMock = jest.fn();
const confirmMock = jest.fn();
jest.mock('@/lib/test-categories/client', () => ({
  listTests: (...a: unknown[]) => listMock(...a),
  changeTestCategory: (...a: unknown[]) => changeMock(...a),
  listSuggestions: (...a: unknown[]) => suggestMock(...a),
  confirmSuggestions: (...a: unknown[]) => confirmMock(...a),
}));

const copy = staffCopy.masters.tests;
const errors = staffCopy.masters.errors;

const row = (over: Partial<TestRow> = {}): TestRow => ({
  id: 't-cbc',
  code: 'CBC',
  name: 'Complete blood count',
  active: true,
  category: 'LAB',
  modality: null,
  ...over,
});
const xray = row({
  id: 't-xr',
  code: 'XRC',
  name: 'X-Ray Chest',
  category: 'RADIOLOGY',
  modality: 'XRAY',
});
const response = (items: TestRow[]): TestsResponse => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 25,
  categories: ['LAB', 'RADIOLOGY'],
  modalities: ['XRAY', 'USG', 'CT', 'MRI', 'OTHER'],
});
const suggestion = (over: Partial<SuggestionRow> = {}): SuggestionRow => ({
  ...row({ id: 't-usg', code: 'USGA', name: 'USG Abdomen' }),
  suggestedModality: 'USG',
  ...over,
});

const renderScreen = (items = [row(), xray]) =>
  render(<TestsScreen initial={response(items)} initialErrorCode={null} />);

beforeEach(() => {
  listMock.mockReset();
  changeMock.mockReset();
  suggestMock.mockReset();
  confirmMock.mockReset();
});

describe('TestsScreen', () => {
  it('lists every test with its category and kind of scan, in the words of the copy file', () => {
    renderScreen();
    const table = screen.getByRole('table', { name: copy.title });
    expect(within(table).getByText('Complete blood count')).toBeTruthy();
    expect(within(table).getByText(copy.categories.LAB!)).toBeTruthy();
    expect(within(table).getByText(copy.categories.RADIOLOGY!)).toBeTruthy();
    expect(within(table).getByText(copy.modalities.XRAY!)).toBeTruthy();
  });

  it('the category filter shows All, Lab and Radiology and asks the API for the chosen one', async () => {
    renderScreen();
    listMock.mockResolvedValue({ ok: true, data: response([xray]) });
    const group = screen.getByRole('group', { name: copy.filterLabel });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([copy.filters.all, copy.filters.LAB, copy.filters.RADIOLOGY]);
    fireEvent.click(within(group).getByRole('button', { name: copy.filters.RADIOLOGY! }));
    await waitFor(() =>
      expect(listMock).toHaveBeenCalledWith({ q: '', category: 'RADIOLOGY', page: 1 }),
    );
    expect(await screen.findByText('X-Ray Chest')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Complete blood count')).toBeNull());
  });

  it('says so when it could not load and offers to try again', async () => {
    render(<TestsScreen initial={null} initialErrorCode="UNAVAILABLE" />);
    expect(screen.getByRole('alert')).toBeTruthy();
    listMock.mockResolvedValue({ ok: true, data: response([row()]) });
    fireEvent.click(screen.getByRole('button', { name: staffCopy.states.retry }));
    expect(await screen.findByText('Complete blood count')).toBeTruthy();
  });

  it('shows an empty state when the filter matches nothing', async () => {
    renderScreen();
    listMock.mockResolvedValue({ ok: true, data: response([]) });
    fireEvent.click(screen.getByRole('button', { name: copy.filters.LAB! }));
    expect(await screen.findByText(copy.empty)).toBeTruthy();
  });

  it('Edit: the kind of scan is asked only for Radiology, and Save sends the pair', async () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: `Complete blood count: ${copy.edit}` }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText(copy.modalityLabel)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(copy.categoryLabel), {
      target: { value: 'RADIOLOGY' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.modalityLabel), {
      target: { value: 'CT' },
    });
    changeMock.mockResolvedValue({
      ok: true,
      data: row({ category: 'RADIOLOGY', modality: 'CT' }),
    });
    listMock.mockResolvedValue({
      ok: true,
      data: response([row({ category: 'RADIOLOGY', modality: 'CT' }), xray]),
    });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
    await waitFor(() =>
      expect(changeMock).toHaveBeenCalledWith('t-cbc', { category: 'RADIOLOGY', modality: 'CT' }),
    );
    expect(await screen.findByText(copy.saved)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Edit: a refused save shows the plain sentence and keeps the dialog open', async () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: `Complete blood count: ${copy.edit}` }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(copy.categoryLabel), {
      target: { value: 'RADIOLOGY' },
    });
    changeMock.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'MASTER_INVALID',
      reason: 'MODALITY_REQUIRED',
    });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
    expect(await within(dialog).findByText(errors.reasons.MODALITY_REQUIRED!)).toBeTruthy();
    expect(changeMock).toHaveBeenCalledWith('t-cbc', { category: 'RADIOLOGY', modality: null });
  });

  it('Edit: moving back to Lab sends no modality', async () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: `X-Ray Chest: ${copy.edit}` }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(copy.categoryLabel), {
      target: { value: 'LAB' },
    });
    changeMock.mockResolvedValue({ ok: true, data: row({ id: 't-xr' }) });
    listMock.mockResolvedValue({ ok: true, data: response([row(), row({ id: 't-xr' })]) });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.save }));
    await waitFor(() =>
      expect(changeMock).toHaveBeenCalledWith('t-xr', { category: 'LAB', modality: null }),
    );
  });

  describe('likely scans', () => {
    it('only suggests: nothing is sent until tests are ticked and the move is confirmed', async () => {
      renderScreen();
      suggestMock.mockResolvedValue({
        ok: true,
        data: {
          items: [
            suggestion(),
            suggestion({ id: 't-ct', code: 'CTB', name: 'CT Brain', suggestedModality: 'CT' }),
          ],
          max: 200,
        },
      });
      fireEvent.click(screen.getByRole('button', { name: copy.suggestionsFind }));
      expect(await screen.findByText('USG Abdomen')).toBeTruthy();
      const move = screen.getByRole('button', { name: copy.suggestionsMove });
      expect((move as HTMLButtonElement).disabled).toBe(true);
      expect(confirmMock).not.toHaveBeenCalled();

      fireEvent.click(screen.getByLabelText(/USG Abdomen/));
      expect(screen.getByText(copy.suggestionsTickedCount.replace('{n}', '1'))).toBeTruthy();
      fireEvent.click(move);
      const confirm = screen.getByRole('dialog', { name: copy.confirmTitle });
      expect(within(confirm).getByText(copy.confirmBody.replace('{n}', '1'))).toBeTruthy();
      expect(confirmMock).not.toHaveBeenCalled(); // asking is not doing

      confirmMock.mockResolvedValue({ ok: true, data: { moved: 1 } });
      suggestMock.mockResolvedValue({
        ok: true,
        data: {
          items: [
            suggestion({ id: 't-ct', code: 'CTB', name: 'CT Brain', suggestedModality: 'CT' }),
          ],
          max: 200,
        },
      });
      listMock.mockResolvedValue({ ok: true, data: response([row(), xray]) });
      fireEvent.click(within(confirm).getByRole('button', { name: copy.confirmMove }));
      await waitFor(() => expect(confirmMock).toHaveBeenCalledWith(['t-usg']));
      expect(await screen.findByText(copy.moved.replace('{n}', '1'))).toBeTruthy();
      await waitFor(() => expect(screen.queryByText('USG Abdomen')).toBeNull());
      expect(screen.getByText('CT Brain')).toBeTruthy();
    });

    it('Cancel in the question moves nothing; a refusal shows its sentence', async () => {
      renderScreen();
      suggestMock.mockResolvedValue({ ok: true, data: { items: [suggestion()], max: 200 } });
      fireEvent.click(screen.getByRole('button', { name: copy.suggestionsFind }));
      fireEvent.click(await screen.findByLabelText(/USG Abdomen/));
      fireEvent.click(screen.getByRole('button', { name: copy.suggestionsMove }));
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: copy.cancel }),
      );
      expect(confirmMock).not.toHaveBeenCalled();

      confirmMock.mockResolvedValue({
        ok: false,
        status: 409,
        code: 'MASTER_CONFLICT',
        reason: 'NOT_SUGGESTED',
      });
      fireEvent.click(screen.getByRole('button', { name: copy.suggestionsMove }));
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: copy.confirmMove }),
      );
      expect(await screen.findByText(errors.conflicts.NOT_SUGGESTED!)).toBeTruthy();
    });

    it('says so when nothing looks like a scan, and when the list cannot be loaded', async () => {
      renderScreen();
      suggestMock.mockResolvedValue({ ok: true, data: { items: [], max: 200 } });
      fireEvent.click(screen.getByRole('button', { name: copy.suggestionsFind }));
      expect(await screen.findByText(copy.suggestionsEmpty)).toBeTruthy();
      suggestMock.mockResolvedValue({ ok: false, status: 500, code: 'UNAVAILABLE' });
      fireEvent.click(screen.getByRole('button', { name: copy.suggestionsFind }));
      expect(await screen.findByText(copy.suggestionsLoadError)).toBeTruthy();
    });
  });
});
