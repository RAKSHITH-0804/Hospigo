import { fireEvent, render, screen } from '@testing-library/react';
import { BackButton } from '@/components/shell/back-button';
import { staffCopy } from '@/config/staff-copy';
import { NavHistoryProvider } from '@/lib/nav/nav-history';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';

let mockPath = '/app/patients';
const push = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useRouter: () => ({ push, replace: jest.fn(), refresh: jest.fn() }),
}));

function Shell({ extra }: { extra?: React.ReactNode }) {
  return (
    <NavHistoryProvider>
      <BackButton />
      {extra}
    </NavHistoryProvider>
  );
}

function open(path: string, rerender: (ui: React.ReactElement) => void, extra?: React.ReactNode) {
  mockPath = path;
  rerender(<Shell extra={extra} />);
}

beforeEach(() => {
  push.mockReset();
  mockPath = '/app/patients';
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe('the shared Back button', () => {
  it('is a real labelled button; it returns to the last page opened in the app (A then B, Back lands on A)', () => {
    const { rerender } = render(<Shell />);
    open('/app/patients/p1', rerender);
    const back = screen.getByRole('button', { name: staffCopy.back });
    expect(back.tagName).toBe('BUTTON');
    fireEvent.click(back);
    expect(push).toHaveBeenCalledWith('/app/patients');
  });

  it('a page opened directly goes to its parent', () => {
    mockPath = '/app/opd/visits/v1/consult';
    render(<Shell />);
    fireEvent.click(screen.getByRole('button', { name: staffCopy.back }));
    expect(push).toHaveBeenCalledWith('/app/opd');
  });

  it('is not shown on the home pages', () => {
    mockPath = '/app';
    const { unmount } = render(<Shell />);
    expect(screen.queryByRole('button', { name: staffCopy.back })).toBeNull();
    unmount();
    mockPath = '/admin';
    render(<Shell />);
    expect(screen.queryByRole('button', { name: staffCopy.back })).toBeNull();
  });

  it('keeps nothing in browser storage', () => {
    const { rerender } = render(<Shell />);
    open('/app/patients/p1', rerender);
    open('/app/patients/p1/edit', rerender);
    expect(window.sessionStorage.length + window.localStorage.length).toBe(0);
  });

  it('asks the unsaved-changes question first, and only goes after Leave', () => {
    function Dirty() {
      const { dialog } = useUnsavedGuard(true);
      return <>{dialog}</>;
    }
    mockPath = '/admin/hospitals/h1';
    render(<Shell extra={<Dirty />} />);
    fireEvent.click(screen.getByRole('button', { name: staffCopy.back }));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: staffCopy.hqUi.unsaved.title })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: staffCopy.hqUi.unsaved.stay }));
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: staffCopy.back }));
    fireEvent.click(screen.getByRole('button', { name: staffCopy.hqUi.unsaved.leave }));
    expect(push).toHaveBeenCalledWith('/admin');
  });
});
