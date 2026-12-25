import { act, render, screen, waitFor } from '@testing-library/react';
import { NotificationsProvider } from '@/components/notifications/notifications-provider';
import {
  OwnInpatientReports,
  ReportNoticeChip,
  ReportNoticesBadge,
} from '@/components/radiology/report-notices';

const respond = (body: unknown, ok = true) =>
  jest.fn().mockResolvedValue({ ok, json: async () => body });

afterEach(() => {
  jest.restoreAllMocks();
});

describe("the doctor's New scan report indicator", () => {
  it('shows the count on the menu and a chip on the visit rows that have a new report', async () => {
    const fetchMock = respond({
      count: 3,
      visits: [
        { visitId: 'v1', reports: 2 },
        { visitId: 'v2', reports: 1 },
      ],
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    render(
      <NotificationsProvider enabledIds={['scanReports']}>
        <ReportNoticesBadge />
        <ReportNoticeChip visitId="v1" />
        <ReportNoticeChip visitId="v3" />
      </NotificationsProvider>,
    );
    expect(await screen.findByLabelText('3 new scan reports')).toBeTruthy();
    expect(screen.getAllByText('New scan report')).toHaveLength(1);
    expect(screen.getByLabelText('2 new scan reports')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/staff/radiology/notices', { cache: 'no-store' });
  });

  it('draws nothing at zero, for a person who is not a doctor, and never asks the API when it is off', async () => {
    const fetchMock = respond({ count: 0, visits: [] });
    global.fetch = fetchMock as unknown as typeof fetch;
    const { unmount } = render(
      <NotificationsProvider enabledIds={['scanReports']}>
        <ReportNoticesBadge />
        <ReportNoticeChip visitId="v1" />
      </NotificationsProvider>,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByText('New scan report')).toBeNull();
    expect(document.querySelector('.count-badge')).toBeNull();
    unmount();
    const off = respond({ count: 5, visits: [{ visitId: 'v1', reports: 5 }] });
    global.fetch = off as unknown as typeof fetch;
    render(
      <NotificationsProvider enabledIds={[]}>
        <ReportNoticesBadge />
        <ReportNoticeChip visitId="v1" />
      </NotificationsProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(off).not.toHaveBeenCalled();
    expect(screen.queryByText('New scan report')).toBeNull();
  });

  it('keeps what it had when a poll fails or answers something unexpected', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ count: 1, visits: [{ visitId: 'v1', reports: 1 }] }),
      })
      .mockResolvedValue({ ok: true, json: async () => ({ nonsense: true }) });
    global.fetch = fetchMock as unknown as typeof fetch;
    render(
      <NotificationsProvider enabledIds={['scanReports']}>
        <ReportNoticesBadge />
      </NotificationsProvider>,
    );
    expect(await screen.findByLabelText('1 new scan reports')).toBeTruthy();
  });
});

it('lists the unread inpatient reports for a doctor who may not open the files', async () => {
  global.fetch = respond({
    count: 1,
    visits: [{ visitId: 'v1', reports: 1 }],
    ownFiles: [{ reportId: 'r7', name: 'X-ray chest', ipNumber: 'IP-7' }],
  }) as unknown as typeof fetch;
  render(
    <NotificationsProvider enabledIds={['scanReports']}>
      <OwnInpatientReports />
    </NotificationsProvider>,
  );
  const link = await screen.findByRole('link', { name: 'X-ray chest, IP-7' });
  expect(link.getAttribute('href')).toBe('/api/staff/radiology/reports/r7/file');
});
