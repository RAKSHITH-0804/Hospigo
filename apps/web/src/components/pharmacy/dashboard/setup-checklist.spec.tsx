import { fireEvent, render, screen } from '@testing-library/react';
import { SetupChecklist, type SetupStep } from '@/components/pharmacy/dashboard/setup-checklist';
import { staffCopy } from '@/config/staff-copy';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const copy = staffCopy.pharmacy.dashboard.setup;
const keys = ['profile', 'licences', 'suppliers', 'medicines', 'openingStock', 'access'];
const steps = (doneCount: number): SetupStep[] =>
  keys.map((key, i) => ({ key, done: i < doneCount, href: i < doneCount ? null : `/x/${key}` }));

beforeEach(() => window.localStorage.clear());

describe('the compact set-up card', () => {
  it('is open while fewer than three steps are done, with a Start link on each open step', () => {
    render(<SetupChecklist steps={steps(2)} scope="b1" />);
    expect(screen.getByTestId('pd-setup-progress-text').textContent).toBe('2 of 6 done');
    expect(screen.getByTestId('pd-step-suppliers')).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.hideSteps })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: copy.start })).toHaveLength(4);
  });

  it('is closed from three done steps on, and Show steps opens it', () => {
    render(<SetupChecklist steps={steps(3)} scope="b1" />);
    expect(screen.queryByTestId('pd-step-suppliers')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: copy.showSteps }));
    expect(screen.getByTestId('pd-step-suppliers')).toBeTruthy();
  });

  it('Dismiss for now hides it on this device until a step changes', () => {
    const first = render(<SetupChecklist steps={steps(2)} scope="b1" />);
    fireEvent.click(screen.getByRole('button', { name: copy.dismiss }));
    expect(screen.queryByTestId('pd-setup')).toBeNull();
    first.unmount();
    const same = render(<SetupChecklist steps={steps(2)} scope="b1" />);
    expect(screen.queryByTestId('pd-setup')).toBeNull();
    same.unmount();
    render(<SetupChecklist steps={steps(3)} scope="b1" />);
    expect(screen.getByTestId('pd-setup')).toBeTruthy();
  });

  it('still shows when the storage is not available', () => {
    const spy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<SetupChecklist steps={steps(1)} scope="b1" />);
    expect(screen.getByTestId('pd-setup')).toBeTruthy();
    spy.mockRestore();
  });

  it('is gone when all steps are done', () => {
    render(<SetupChecklist steps={steps(6)} scope="b1" />);
    expect(screen.queryByTestId('pd-setup')).toBeNull();
  });
});
