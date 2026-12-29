import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { OpdQueue } from '@/components/opd/opd-queue';
import { staffCopy } from '@/config/staff-copy';
import { makeQueueItem } from '@/lib/opd/clinical-test-fixtures';
import type { QueueResponse } from '@/lib/opd/clinical-types';

jest.mock('next/link', () => {
  return function Link({ href, children, ...props }: { href: string; children: ReactNode }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

const copy = staffCopy.opd.clinical.queue;

const items = [
  makeQueueItem({ id: 'v1', token: { date: 'd', no: 1, label: 'T1' } }),
  makeQueueItem({
    id: 'v2',
    token: { date: 'd', no: 2, label: 'T2' },
    status: 'IN_CONSULTATION',
    vitalsRecorded: true,
    patient: { id: 'p2', uhid: 'NHEL0002', name: 'Sita Devi', gender: 'F', ageYears: 30 },
    doctor: { id: 'd2', code: 'DR002', name: 'Dr Rao' },
  }),
  makeQueueItem({
    id: 'v3',
    token: { date: 'd', no: 3, label: 'T3' },
    status: 'COMPLETED',
    vitalsRecorded: true,
    completedAt: '2026-11-19T10:00:00.000Z',
    patient: { id: 'p3', uhid: 'NHEL0003', name: 'Anil Seen', gender: 'M', ageYears: 50 },
  }),
];
const data: QueueResponse = { date: '2026-11-19', scope: 'BRANCH', total: 3, doctors: [], items };

/** The list itself: the side panel "Current queue" repeats names and tokens beside it. */
const list = () => within(screen.getByRole('table', { name: copy.title }));

function reception() {
  return render(
    <OpdQueue
      initial={data}
      refreshSeconds={0}
      canOpenConsultation={false}
      canViewNotes={false}
      canRecordVitals={false}
      canPrintClinical
    />,
  );
}

describe('OPD queue for reception (stage e)', () => {
  it('shows the count cards, the filter tabs with counts and the search box', () => {
    reception();
    expect(screen.getByText(copy.cardWaiting).nextElementSibling?.textContent).toBe('1');
    expect(screen.getByText(copy.cardWithDoctor).nextElementSibling?.textContent).toBe('1');
    expect(screen.getByText(copy.cardCompleted).nextElementSibling?.textContent).toBe('1');
    expect(
      screen.getByRole('button', { name: `${copy.tabAll} 3` }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByRole('searchbox', { name: copy.searchLabel })).toBeTruthy();
  });

  it('search narrows the list by patient name, UHID, token or doctor', () => {
    reception();
    const box = screen.getByRole('searchbox', { name: copy.searchLabel });
    fireEvent.change(box, { target: { value: 'sita' } });
    expect(list().getByText('Sita Devi')).toBeTruthy();
    expect(screen.queryByText('Anil Seen')).toBeNull();
    fireEvent.change(box, { target: { value: 'nhel0003' } });
    expect(screen.getByText('Anil Seen')).toBeTruthy();
    expect(list().queryByText('Sita Devi')).toBeNull();
    fireEvent.change(box, { target: { value: 'dr rao' } });
    expect(list().getByText('Sita Devi')).toBeTruthy();
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText(copy.emptyTitle)).toBeTruthy();
  });

  it('a tab filter and the search work together', () => {
    reception();
    fireEvent.click(screen.getByRole('button', { name: `${copy.tabCompleted} 1` }));
    expect(screen.getByText('Anil Seen')).toBeTruthy();
    expect(list().queryByText('Sita Devi')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: copy.searchLabel }), {
      target: { value: 'sita' },
    });
    expect(screen.queryByText('Anil Seen')).toBeNull();
  });

  it('shows the visit status as words and no payment column (the queue data has no payment status)', () => {
    reception();
    const table = screen.getByRole('table', { name: copy.title });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers.some((h) => /pay/i.test(h ?? ''))).toBe(false);
    expect(within(table).getAllByText(copy.statusCompleted).length).toBeGreaterThan(0);
    expect(items.some((i) => 'paymentStatus' in i)).toBe(false);
  });

  it('reception gets no clinical action: no Open consultation, no Vitals, only the print links of a completed visit', () => {
    reception();
    expect(screen.queryByRole('link', { name: copy.open })).toBeNull();
    expect(screen.queryByRole('link', { name: copy.vitals })).toBeNull();
    expect(screen.queryByRole('link', { name: copy.view })).toBeNull();
    // direct printing: buttons, no link to a page
    expect(screen.getAllByRole('button', { name: copy.printPrescription }).length).toBe(1);
    expect(screen.getAllByRole('button', { name: copy.printReport }).length).toBe(1);
  });
});
