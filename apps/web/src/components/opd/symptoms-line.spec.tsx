import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { OpdQueue } from '@/components/opd/opd-queue';
import { SymptomsLine } from '@/components/opd/symptoms-line';
import { VisitsPanel } from '@/components/opd/visit-lists';
import { staffCopy } from '@/config/staff-copy';
import { makeQueueItem } from '@/lib/opd/clinical-test-fixtures';
import type { VisitsTabData, VisitView } from '@/lib/opd/types';

const saveMock = jest.fn();
jest.mock('@/lib/opd/client', () => ({
  ...jest.requireActual('@/lib/opd/client'),
  saveReceptionSymptoms: (...args: unknown[]) => saveMock(...args),
}));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const copy = staffCopy.opd.symptoms;
beforeEach(() => saveMock.mockReset());

describe('Edit symptoms (until the doctor starts)', () => {
  it('opens a small inline editor, saves, and shows the new line at once', async () => {
    saveMock.mockResolvedValue({ ok: true, data: { receptionSymptoms: 'Headache' } });
    render(<SymptomsLine visitId="v1" initial="Cold" editable />);
    expect(screen.getByText('Cold')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: copy.edit }));
    fireEvent.change(screen.getByLabelText(copy.label), { target: { value: 'Headache' } });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    await waitFor(() => expect(screen.getByText('Headache')).toBeTruthy());
    expect(saveMock).toHaveBeenCalledWith('v1', 'Headache');
    expect(screen.queryByLabelText(copy.label)).toBeNull();
  });

  it('Cancel closes the editor and sends nothing', () => {
    render(<SymptomsLine visitId="v1" initial="Cold" editable />);
    fireEvent.click(screen.getByRole('button', { name: copy.edit }));
    fireEvent.click(screen.getByRole('button', { name: copy.cancel }));
    expect(screen.getByText('Cold')).toBeTruthy();
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('once the doctor has started, the API refuses and the editor says so', async () => {
    saveMock.mockResolvedValue({ ok: false, code: 'CONSULTATION_STARTED', status: 409 });
    render(<SymptomsLine visitId="v1" initial={null} editable />);
    fireEvent.click(screen.getByRole('button', { name: copy.edit }));
    fireEvent.change(screen.getByLabelText(copy.label), { target: { value: 'Fever' } });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(copy.started));
  });

  it('is not offered when the visit is not waiting or the person may not bill', () => {
    render(<SymptomsLine visitId="v1" initial="Cold" editable={false} />);
    expect(screen.queryByRole('button', { name: copy.edit })).toBeNull();
    expect(screen.getByText('Cold')).toBeTruthy();
  });
});

describe('where the action is offered', () => {
  const waiting = makeQueueItem({ id: 'w', receptionSymptoms: 'Cold' });
  const started = makeQueueItem({ id: 's', status: 'IN_CONSULTATION', receptionSymptoms: 'Fever' });
  const data = {
    date: '2026-11-19',
    scope: 'BRANCH' as const,
    total: 2,
    doctors: [],
    items: [waiting, started],
  };

  it('OPD queue: only on Waiting visits, and only with canEditSymptoms', () => {
    const view = render(
      <OpdQueue
        initial={data}
        refreshSeconds={0}
        canOpenConsultation={false}
        canViewNotes={false}
        canRecordVitals={false}
        canEditSymptoms
      />,
    );
    expect(screen.getAllByRole('button', { name: copy.edit })).toHaveLength(1);
    expect(screen.getByText('Fever')).toBeTruthy();
    view.unmount();
    render(
      <OpdQueue
        initial={data}
        refreshSeconds={0}
        canOpenConsultation={false}
        canViewNotes={false}
        canRecordVitals={false}
      />,
    );
    expect(screen.queryByRole('button', { name: copy.edit })).toBeNull();
  });

  it('Patients, Visits tab: only on Waiting visits, and only with canEditSymptoms', () => {
    const visit = (over: Partial<VisitView>): VisitView =>
      ({
        id: 'v',
        status: 'WAITING',
        visitType: 'NEW',
        visitDate: '2026-11-19',
        branch: { id: 'b', name: 'Main' },
        patient: {
          id: 'p',
          uhid: 'U',
          name: 'N',
          gender: null,
          dobIsEstimated: false,
          ageYears: 3,
          age: null,
        },
        doctor: { id: 'd', code: 'D', name: 'Dr' },
        token: null,
        receptionSymptoms: 'Cold',
        ...over,
      }) as VisitView;
    const tab: VisitsTabData = {
      status: 'ok',
      data: {
        items: [visit({ id: 'a' }), visit({ id: 'b', status: 'COMPLETED' })],
        total: 2,
        page: 1,
        pageSize: 10,
      },
    };
    const view = render(
      <VisitsPanel tab={tab} hrefFor={() => '/x'} canSeeReceipt={false} canEditSymptoms />,
    );
    expect(screen.getAllByRole('button', { name: copy.edit })).toHaveLength(1);
    view.unmount();
    render(<VisitsPanel tab={tab} hrefFor={() => '/x'} canSeeReceipt={false} />);
    expect(screen.queryByRole('button', { name: copy.edit })).toBeNull();
  });

  it('OPD queue: a completed visit prints its prescription and report directly, with no link to a page', () => {
    const done = makeQueueItem({
      id: 'c',
      status: 'COMPLETED',
      completedAt: '2026-11-19T05:00:00.000Z',
    });
    render(
      <OpdQueue
        initial={{ ...data, items: [done] }}
        refreshSeconds={0}
        canOpenConsultation={false}
        canViewNotes={false}
        canRecordVitals={false}
        canPrintClinical
      />,
    );
    expect(
      screen.getByRole('button', { name: staffCopy.opd.clinical.queue.printPrescription }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: staffCopy.opd.clinical.queue.printReport }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('link', { name: staffCopy.opd.clinical.queue.printReport }),
    ).toBeNull();
  });
});
