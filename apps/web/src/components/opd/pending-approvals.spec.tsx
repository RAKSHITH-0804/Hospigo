import { act, fireEvent, render, screen } from '@testing-library/react';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { NotificationsProvider } from '@/components/notifications/notifications-provider';
import { PendingBadge } from '@/components/opd/pending-approvals';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.notifications.sources.refunds!;

function respond(counts: number[]) {
  let i = 0;
  const fetchMock = jest.fn().mockImplementation(async () => ({
    ok: true,
    json: async () => ({ count: counts[Math.min(i++, counts.length - 1)] }),
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe('pending approvals', () => {
  const originalFetch = global.fetch;
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    global.fetch = originalFetch;
  });

  it('shows the number next to a label, and nothing at zero', async () => {
    respond([3, 0]);
    render(
      <NotificationsProvider enabledIds={['refunds']}>
        <span>OPD queue</span>
        <PendingBadge />
      </NotificationsProvider>,
    );
    await act(async () => {});
    expect(screen.getByLabelText('3 waiting for approval').textContent).toBe('3');
    await act(async () => {
      jest.advanceTimersByTime(opdWebConfig.approvalsPollSeconds * 1000);
    });
    expect(screen.queryByLabelText(/waiting for approval/)).toBeNull();
  });

  it('asks again every few seconds and tells the person when a NEW request arrives', async () => {
    const fetchMock = respond([1, 1, 2]);
    render(
      <NotificationsProvider enabledIds={['refunds']}>
        <PendingBadge />
      </NotificationsProvider>,
    );
    await act(async () => {});
    expect(screen.queryByText(copy.toast!)).toBeNull(); // the first number is not "new"
    await act(async () => {
      jest.advanceTimersByTime(opdWebConfig.approvalsPollSeconds * 1000);
    });
    expect(screen.queryByText(copy.toast!)).toBeNull(); // unchanged
    await act(async () => {
      jest.advanceTimersByTime(opdWebConfig.approvalsPollSeconds * 1000);
    });
    expect(screen.getByRole('status').textContent).toBe(copy.toast);
    expect(screen.getByLabelText('2 waiting for approval')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      '/api/staff/opd/refund-requests/pending-count',
    );
  });

  it('a person who cannot approve never asks and sees no bell or badge', async () => {
    const fetchMock = respond([5]);
    render(
      <NotificationsProvider enabledIds={[]}>
        <NotificationBell />
        <PendingBadge />
      </NotificationsProvider>,
    );
    await act(async () => {
      jest.advanceTimersByTime(opdWebConfig.approvalsPollSeconds * 3000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByLabelText(/waiting for approval/)).toBeNull();
  });

  it('the bell shows the number and opens a panel with a link to the requests', async () => {
    respond([4]);
    render(
      <NotificationsProvider enabledIds={['refunds']}>
        <NotificationBell />
      </NotificationsProvider>,
    );
    await act(async () => {});
    const bell = screen.getByRole('button', { name: '4 new notifications' });
    fireEvent.click(bell);
    const link = screen.getByRole('link', { name: /Refund requests/ });
    expect(link.getAttribute('href')).toBe('/app/billing/refunds');
    expect(link.textContent).toContain('4 waiting for approval');
  });

  it('a failed poll keeps the last number', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ count: 2 }) })
      .mockRejectedValue(new Error('offline'));
    global.fetch = fetchMock as unknown as typeof fetch;
    render(
      <NotificationsProvider enabledIds={['refunds']}>
        <PendingBadge />
      </NotificationsProvider>,
    );
    await act(async () => {});
    await act(async () => {
      jest.advanceTimersByTime(opdWebConfig.approvalsPollSeconds * 1000);
    });
    expect(screen.getByLabelText('2 waiting for approval')).toBeTruthy();
  });
});
