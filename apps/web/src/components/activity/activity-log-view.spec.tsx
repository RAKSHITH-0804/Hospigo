import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ActivityLogView } from '@/components/activity/activity-log-view';
import { staffCopy } from '@/config/staff-copy';
import type { ActivityFiltersPayload, ActivityItem, ActivityPage } from '@/lib/activity/types';

const fetchPage = jest.fn();
jest.mock('@/lib/activity/client', () => ({
  fetchActivityPage: (...a: unknown[]) => fetchPage(...a),
}));

const copy = staffCopy.activity;

const item = (over: Partial<ActivityItem>): ActivityItem => ({
  id: 'a1',
  at: '2026-12-14T10:00:00.000Z',
  actorName: 'Meera Nair',
  actorRole: 'SUPER_ADMIN',
  branch: 'Main',
  module: 'PHARMACY',
  action: 'PHARMACY_BILL_PRINT',
  actionType: 'PRINT',
  result: 'SUCCESS',
  statusCode: 200,
  entityType: 'PHARMACY_SALE',
  entityLabel: 'S-2627-0007',
  ...over,
});

const filters: ActivityFiltersPayload = {
  scope: 'HOSPITAL',
  modules: ['OPD', 'PHARMACY'],
  actionTypes: ['PRINT', 'LOGIN'],
  results: ['SUCCESS', 'FAILURE'],
  branches: [
    { id: 'b1', name: 'Main' },
    { id: 'b2', name: 'East' },
  ],
  users: [{ id: 'u1', name: 'Meera Nair' }],
  roles: [{ code: 'SUPER_ADMIN', name: 'Super Admin' }],
};

const page = (items: ActivityItem[], nextCursor: string | null = null): ActivityPage => ({
  items,
  nextCursor,
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
});
afterEach(() => jest.useRealTimers());

describe('ActivityLogView', () => {
  it('shows who, role, branch, module, action, the record number and the result', () => {
    render(
      <ActivityLogView
        variant="hospital"
        endpoint="/api/staff/activity"
        initialPage={page([
          item({}),
          item({
            id: 'a2',
            result: 'FAILURE',
            statusCode: 403,
            action: 'ACCESS_REFUSED',
            entityLabel: null,
          }),
        ])}
        filtersData={filters}
      />,
    );
    expect(screen.getAllByText('Meera Nair', { selector: 'span' })).toHaveLength(2);
    expect(screen.getByText('S-2627-0007')).toBeTruthy();
    expect(screen.getByText('Pharmacy bill print')).toBeTruthy();
    expect(screen.getByText(copy.actions.ACCESS_REFUSED!)).toBeTruthy();
    // the reader sees "Refused"; the status number stays on hover
    expect(screen.getByText(copy.refusedResult).getAttribute('title')).toBe(copy.refusedTip);
    expect(screen.getByRole('columnheader', { name: copy.columns.record })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: copy.columns.branch })).toBeTruthy();
  });

  it('says a refused request in a sentence, never as a route, with no kind under it', () => {
    render(
      <ActivityLogView
        variant="hospital"
        endpoint="/api/staff/activity"
        initialPage={page([
          item({
            module: 'IPD',
            action: 'POST /ipd/admissions/:id/cancel',
            actionType: 'DELETE',
            result: 'FAILURE',
            statusCode: 409,
            errorCode: 'IPD_CONFLICT',
            reason: 'HAS_DEPOSIT',
            entityLabel: '2026/0007',
          }),
        ])}
        filtersData={filters}
      />,
    );
    expect(
      screen.getByText('Tried to cancel an admission. Refused: a deposit is held.'),
    ).toBeTruthy();
    expect(screen.getByRole('table').textContent).not.toContain('/ipd/');
    expect(screen.queryByText(copy.actionTypes.DELETE!, { selector: 'span' })).toBeNull();
    expect(screen.getByText('2026/0007')).toBeTruthy();
    expect(screen.getByText(copy.refusedResult)).toBeTruthy();
  });

  it('the HQ view has a Hospital column and no Record column; the HQ person is named HQ', () => {
    render(
      <ActivityLogView
        variant="hq"
        endpoint="/api/staff/indigo/activity"
        initialPage={page([item({ hospital: null, entityLabel: 'MUST-NOT-SHOW' })])}
        filtersData={{
          ...filters,
          hospitals: [{ id: 'h1', name: 'Lakeshore' }],
          branches: undefined,
        }}
      />,
    );
    expect(screen.queryByRole('columnheader', { name: copy.columns.record })).toBeNull();
    expect(screen.queryByText('MUST-NOT-SHOW')).toBeNull();
    expect(screen.getByRole('columnheader', { name: copy.columns.hospital })).toBeTruthy();
    expect(screen.getByText(copy.hqPerson)).toBeTruthy();
    expect(screen.getByLabelText(copy.hospital)).toBeTruthy();
    expect(screen.getByPlaceholderText(copy.searchPlaceholderHq)).toBeTruthy();
  });

  it('a filter starts again from the newest line; Show older appends the next page', async () => {
    fetchPage.mockResolvedValueOnce({
      ok: true,
      data: page([item({ id: 'f1', action: 'AUTH_LOGIN_SUCCESS', actionType: 'LOGIN' })], 'CUR1'),
    });
    fetchPage.mockResolvedValueOnce({
      ok: true,
      data: page([item({ id: 'f2', action: 'AUTH_LOGOUT', actionType: 'LOGOUT' })]),
    });
    render(
      <ActivityLogView
        variant="hospital"
        endpoint="/api/staff/activity"
        initialPage={page([item({})])}
        filtersData={filters}
      />,
    );
    // nothing is fetched on the first paint
    expect(fetchPage).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(copy.type), { target: { value: 'LOGIN' } });
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    await waitFor(() => expect(screen.getByText(copy.actions.AUTH_LOGIN_SUCCESS!)).toBeTruthy());
    expect(fetchPage).toHaveBeenLastCalledWith('/api/staff/activity', { type: 'LOGIN' });
    expect(screen.queryByText('Pharmacy bill print')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: copy.older }));
    await waitFor(() => expect(screen.getByText(copy.actions.AUTH_LOGOUT!)).toBeTruthy());
    expect(fetchPage).toHaveBeenLastCalledWith('/api/staff/activity', {
      type: 'LOGIN',
      cursor: 'CUR1',
    });
    expect(screen.getByText(copy.actions.AUTH_LOGIN_SUCCESS!)).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.older })).toBeNull();
  });

  it('the search waits for a pause in typing, and Clear filters resets everything', async () => {
    fetchPage.mockResolvedValue({ ok: true, data: page([]) });
    render(
      <ActivityLogView
        variant="hospital"
        endpoint="/api/staff/activity"
        initialPage={page([item({})])}
        filtersData={filters}
      />,
    );
    const box = screen.getByLabelText(copy.search);
    fireEvent.change(box, { target: { value: 'S-26' } });
    fireEvent.change(box, { target: { value: 'S-2627' } });
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenLastCalledWith('/api/staff/activity', { q: 'S-2627' });
    await waitFor(() => expect(screen.getByText(copy.empty)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: copy.clear }));
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(fetchPage).toHaveBeenLastCalledWith('/api/staff/activity', {});
    expect(within(document.body).queryByRole('button', { name: copy.clear })).toBeNull();
  });

  it('says so when the filters are not valid', async () => {
    fetchPage.mockResolvedValue({ ok: false, status: 400, code: 'ACTIVITY_QUERY_INVALID' });
    render(
      <ActivityLogView
        variant="hospital"
        endpoint="/api/staff/activity"
        initialPage={page([item({})])}
        filtersData={filters}
      />,
    );
    fireEvent.change(screen.getByLabelText(copy.module), { target: { value: 'OPD' } });
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(copy.invalid);
  });
});
