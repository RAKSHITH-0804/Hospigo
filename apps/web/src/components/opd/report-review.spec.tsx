import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReportReviewButton } from '@/components/opd/report-review';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { clearClientRefreshLatchForTests, setClientActiveBranch } from '@/lib/auth/client-session';

const copy = staffCopy.opd.reportReview;
const fetchMock = jest.fn();
const json = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

const eligible = {
  patient: { id: 'p1', uhid: 'NH0001', name: 'Ravi Kumar' },
  reportReady: true,
  eligible: true,
  orderingVisitId: 'v1',
  doctorName: 'Dr. Vinayak Hegde',
  reason: null,
};
const notFree = {
  patient: { id: 'p2', uhid: 'NH0002', name: 'Sita Devi' },
  reportReady: true,
  eligible: false,
  orderingVisitId: null,
  doctorName: null,
  reason: 'NO_RECENT_CONSULTATION',
};

describe('Report review window', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    clearClientRefreshLatchForTests();
    setClientActiveBranch('branch-1');
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('opens from the button, asks for two characters, and shows only that a report is ready (no scan, no report)', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      expect(url).toBe('/api/staff/radiology/report-reviews/candidates?q=ravi');
      return json({ items: [eligible] });
    });
    render(<ReportReviewButton />);
    fireEvent.click(screen.getByRole('button', { name: copy.open }));
    expect(screen.getByText(copy.searchHint)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(copy.searchLabel), { target: { value: 'ravi' } });
    expect(await screen.findByText('Ravi Kumar')).toBeTruthy();
    expect(screen.getByText(copy.reportReady)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/X-ray|CT head|\.pdf/i);
  });

  it('starts the review with the earlier visit and says it was added (no token, no fee)', async () => {
    const raised = jest.fn();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/staff/radiology/report-reviews' && init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({ patientId: 'p1', orderingVisitId: 'v1' });
        return json({ replayed: false, visitId: 'rv1' }, 201);
      }
      return json({ items: [eligible] });
    });
    render(<ReportReviewButton presetQuery="NH0001" onRaised={raised} />);
    fireEvent.click(screen.getByRole('button', { name: copy.open }));
    fireEvent.click(
      await screen.findByRole('button', { name: fill(copy.startLabel, { name: 'Ravi Kumar' }) }),
    );
    expect(await screen.findByText(copy.added)).toBeTruthy();
    expect(raised).toHaveBeenCalledWith('rv1');
    expect(
      screen.queryByRole('button', { name: fill(copy.startLabel, { name: 'Ravi Kumar' }) }),
    ).toBeNull();
  });

  it('a patient with no recent paid consultation gets no start button: raise a normal paid visit', async () => {
    fetchMock.mockImplementation(async () => json({ items: [notFree] }));
    render(<ReportReviewButton presetQuery="NH0002" />);
    fireEvent.click(screen.getByRole('button', { name: copy.open }));
    expect(await screen.findByText(copy.notFree)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: fill(copy.startLabel, { name: 'Ravi Kumar' }) }),
    ).toBeNull();
  });

  it('a refusal from the API (already raised) shows its sentence and keeps the window open', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return json({ code: 'RADIOLOGY_CONFLICT', reason: 'ALREADY_RAISED' }, 409);
      }
      return json({ items: [eligible] });
    });
    render(<ReportReviewButton presetQuery="NH0001" />);
    fireEvent.click(screen.getByRole('button', { name: copy.open }));
    fireEvent.click(
      await screen.findByRole('button', { name: fill(copy.startLabel, { name: 'Ravi Kumar' }) }),
    );
    await waitFor(() => expect(screen.getByText(copy.alreadyRaised)).toBeTruthy());
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('a failed search says so', async () => {
    fetchMock.mockImplementation(async () => json({ code: 'UNAVAILABLE' }, 502));
    render(<ReportReviewButton presetQuery="NH0001" />);
    fireEvent.click(screen.getByRole('button', { name: copy.open }));
    expect(await screen.findByText(copy.searchError)).toBeTruthy();
  });
});
