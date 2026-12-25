import { act, fireEvent, render, screen } from '@testing-library/react';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { NotificationsProvider } from '@/components/notifications/notifications-provider';
import { NOTIFICATION_SOURCES, notificationIdsFor } from '@/config/notifications';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.notifications;

/** Each route answers with its own number (and the scan notices with their visits). */
function answers(counts: Record<string, number>) {
  const fetchMock = jest.fn().mockImplementation(async (url: string) => ({
    ok: true,
    json: async () =>
      url.includes('radiology/notices')
        ? { count: counts.scanReports ?? 0, visits: [] }
        : { count: url.includes('refund') ? (counts.refunds ?? 0) : (counts.leave ?? 0) },
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

function mount(ids: Array<'refunds' | 'leave' | 'scanReports'>) {
  return render(
    <div>
      <button type="button">outside</button>
      <NotificationsProvider enabledIds={ids}>
        <NotificationBell />
      </NotificationsProvider>
    </div>,
  );
}

describe('the notification registry', () => {
  it('asks each person only about what their permissions and modules allow', () => {
    expect(notificationIdsFor(['opd.refunds.approve'], [])).toEqual(['refunds']);
    expect(notificationIdsFor(['opd.doctors.write', 'opd.refunds.approve'], [])).toEqual([
      'refunds',
      'leave',
    ]);
    // scan reports need the Radiology module on AND both rights of a doctor
    expect(notificationIdsFor(['radiology.report.read', 'opd.notes.write'], [])).toEqual([]);
    expect(notificationIdsFor(['radiology.report.read', 'opd.notes.write'], ['RADIOLOGY'])).toEqual(
      ['scanReports'],
    );
    expect(notificationIdsFor([], ['RADIOLOGY'])).toEqual([]);
  });

  it('every kind has its words, a route, a link and a permission', () => {
    for (const source of NOTIFICATION_SOURCES) {
      expect(copy.sources[source.id]?.title).toBeTruthy();
      expect(copy.sources[source.id]?.line).toContain('{count}');
      expect(source.endpoint).toMatch(/^\/api\/staff\//);
      expect(source.href).toMatch(/^\/app\//);
      expect(source.permissions.length).toBeGreaterThan(0);
    }
  });
});

describe('the bell', () => {
  const originalFetch = global.fetch;
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    global.fetch = originalFetch;
  });

  it('is not there for a person who is asked about nothing, and never asks the API', async () => {
    const fetchMock = answers({ refunds: 5 });
    mount([]);
    await act(async () => {
      jest.advanceTimersByTime(opdWebConfig.approvalsPollSeconds * 3000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /notifications/i })).toBeNull();
  });

  it('asks every kind in ONE poll, shows ONE badge with the total, and lists each kind with its number and link', async () => {
    const fetchMock = answers({ refunds: 2, leave: 1, scanReports: 3 });
    mount(['refunds', 'leave', 'scanReports']);
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const bell = screen.getByRole('button', { name: '6 new notifications' });
    expect(document.querySelectorAll('.approvals-bell .count-badge')).toHaveLength(1);
    expect(bell.textContent).toBe('6');
    fireEvent.click(bell);
    expect(bell.getAttribute('aria-expanded')).toBe('true');
    const rows = screen.getAllByRole('link');
    expect(rows.map((r) => r.getAttribute('href'))).toEqual([
      '/app/billing/refunds',
      '/app/administration/doctors',
      '/app/opd',
    ]);
    expect(rows[0]!.textContent).toContain('2 waiting for approval');
    expect(rows[1]!.textContent).toContain('1 waiting for a decision');
    expect(rows[2]!.textContent).toContain('3 new scan reports');
    // a second round asks the three routes again, once each
    await act(async () => {
      jest.advanceTimersByTime(opdWebConfig.approvalsPollSeconds * 1000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('says "Nothing new" when every number is zero, and shows no badge', async () => {
    answers({});
    mount(['refunds', 'leave']);
    await act(async () => {});
    const bell = screen.getByRole('button', { name: copy.bellNone });
    expect(document.querySelector('.count-badge')).toBeNull();
    fireEvent.click(bell);
    expect(screen.getByText(copy.nothing)).toBeTruthy();
  });

  it('Escape closes the panel and puts the focus back on the bell; a click outside closes it too', async () => {
    answers({ refunds: 1 });
    mount(['refunds']);
    await act(async () => {});
    const bell = screen.getByRole('button', { name: '1 new notifications' });
    fireEvent.click(bell);
    expect(screen.getByRole('region', { name: copy.panelTitle })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: copy.panelTitle })).toBeNull();
    expect(document.activeElement).toBe(bell);
    fireEvent.click(bell);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'outside' }));
    expect(screen.queryByRole('region', { name: copy.panelTitle })).toBeNull();
    // opening a link closes the panel as well
    fireEvent.click(bell);
    fireEvent.click(screen.getByRole('link', { name: /Refund requests/ }));
    expect(screen.queryByRole('region', { name: copy.panelTitle })).toBeNull();
  });

  it('the rise message stays for refund requests only, and a failed poll keeps the last number', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ count: 1 }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ count: 2 }) })
      .mockRejectedValue(new Error('offline'));
    global.fetch = fetchMock as unknown as typeof fetch;
    mount(['refunds']);
    await act(async () => {});
    expect(screen.queryByRole('status')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(opdWebConfig.approvalsPollSeconds * 1000);
    });
    expect(screen.getByRole('status').textContent).toBe(copy.sources.refunds!.toast);
    await act(async () => {
      jest.advanceTimersByTime(opdWebConfig.approvalsPollSeconds * 1000);
    });
    expect(screen.getByRole('button', { name: '2 new notifications' })).toBeTruthy();
  });
});
