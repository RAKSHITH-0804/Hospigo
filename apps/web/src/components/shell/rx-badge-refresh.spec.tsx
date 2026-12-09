import { act, render, screen } from '@testing-library/react';
import { RxOpenBadge } from '@/components/shell/pharmacy-mode-nav';
import { patientsApi } from '@/lib/patients/client';

jest.mock('next/navigation', () => ({
  usePathname: () => '/app/pharmacy',
  useSearchParams: () => new URLSearchParams(''),
}));
jest.mock('@/lib/patients/client', () => ({
  ...jest.requireActual('@/lib/patients/client'),
  patientsApi: jest.fn(),
}));

const api = patientsApi as jest.Mock;

describe('the Prescriptions count in the sidebar', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    api.mockReset();
    api.mockResolvedValue({ ok: true, data: { count: 4 } });
  });
  afterEach(() => jest.useRealTimers());

  it('is asked again every 60 seconds and when the window gets focus, so it follows the dashboard', async () => {
    render(<RxOpenBadge />);
    await act(async () => {});
    expect(screen.getByText('4')).toBeTruthy();
    expect(api).toHaveBeenCalledTimes(1);

    api.mockResolvedValue({ ok: true, data: { count: 7 } });
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    expect(api).toHaveBeenCalledTimes(2);
    expect(screen.getByText('7')).toBeTruthy();

    api.mockResolvedValue({ ok: true, data: { count: 9 } });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(api).toHaveBeenCalledTimes(3);
    expect(screen.getByText('9')).toBeTruthy();
  });

  it('stops asking when it is removed', async () => {
    const { unmount } = render(<RxOpenBadge />);
    await act(async () => {});
    unmount();
    await act(async () => {
      jest.advanceTimersByTime(180_000);
      window.dispatchEvent(new Event('focus'));
    });
    expect(api).toHaveBeenCalledTimes(1);
  });
});
