import { render, screen, within } from '@testing-library/react';
import { IpdDashboard } from '@/components/ipd/ipd-dashboard';
import { staffCopy } from '@/config/staff-copy';
import type { Rooms } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

const copy = staffCopy.ipd.dashboard;

const rooms: Rooms = {
  categories: [
    { id: 'gen', name: 'General' },
    { id: 'empty', name: 'Isolation' },
  ],
  wards: [
    {
      id: 'w1',
      name: 'First floor',
      categoryId: 'gen',
      gender: 'ANYONE',
      beds: [
        { id: 'b1', bedNo: 1, status: 'OCCUPIED' },
        { id: 'b2', bedNo: 2, status: 'AVAILABLE' },
        { id: 'b3', bedNo: 3, status: 'CLEANING' },
        { id: 'b4', bedNo: 4, status: 'OCCUPIED' },
      ],
    },
  ],
};

const counts = {
  bedsInUse: 2,
  free: 1,
  cleaning: 1,
  admittedToday: 3,
  waiting: 2,
  admissionsByDay: [1, 0, 0, 1, 2, 0, 3].map((count, i) => ({ date: `2026-11-${18 + i}`, count })),
};

const view = (props: Partial<Parameters<typeof IpdDashboard>[0]> = {}) => (
  <IpdDashboard
    counts={counts}
    rooms={rooms}
    subtitle="Main branch · 24/11/2026"
    canAdmit={false}
    canReadAdmissions={false}
    {...props}
  />
);

describe('IPD dashboard', () => {
  it('shows beds in use of all beds, occupancy by category with beds only, and what waits', () => {
    render(view());
    expect(screen.getByText(fill(copy.inUseOf, { n: '2', total: '4' }))).toBeTruthy();
    const table = screen.getByRole('table', { name: copy.occupancy });
    expect(within(table).getByText('General')).toBeTruthy();
    expect(within(table).getByText('50%')).toBeTruthy();
    expect(within(table).queryByText('Isolation')).toBeNull();
    // four columns only: the bar sits with the name, so the % is not pushed off the card
    expect(within(table).getAllByRole('columnheader')).toHaveLength(4);
    const bar = within(table).getByRole('progressbar', { name: 'General' });
    expect(bar.closest('td')?.textContent).toBe('General');
    expect(screen.getByText(fill(copy.waitingLine, { n: '2' }))).toBeTruthy();
    expect(screen.getByText(fill(copy.cleaningLine, { n: '1' }))).toBeTruthy();
  });

  it('charts the admissions of the last 7 days, with the same numbers for a screen reader', () => {
    render(view());
    const table = screen.getByRole('table', { name: copy.weekTitle });
    expect(within(table).getAllByRole('row')).toHaveLength(8);
    expect(within(table).getByRole('row', { name: '24 Nov 3' })).toBeTruthy();
    // each day is a button that says its day and count, with all seven days written under the bars
    expect(screen.getByRole('button', { name: '22 Nov: 2' }).getAttribute('tabindex')).toBe('0');
    expect(screen.getAllByRole('button', { name: / Nov: \d+$/ })).toHaveLength(7);
    expect(screen.getByText(copy.chartToday)).toBeTruthy();
  });

  it('offers New admission only to who may admit, and leaves occupancy out without the rooms', () => {
    const { rerender } = render(view({ rooms: null }));
    expect(screen.queryByRole('table', { name: copy.occupancy })).toBeNull();
    expect(screen.queryByRole('link', { name: copy.newAdmission })).toBeNull();
    rerender(view({ canAdmit: true }));
    expect(screen.getByRole('link', { name: copy.newAdmission })).toBeTruthy();
  });

  it('says when nothing waits, and when the counts could not be read', () => {
    const { rerender } = render(view({ counts: { ...counts, waiting: 0, cleaning: 0 } }));
    expect(screen.getByText(copy.nothing)).toBeTruthy();
    rerender(view({ counts: null }));
    expect(screen.getByRole('alert').textContent).toBe(copy.loadError);
  });
});
