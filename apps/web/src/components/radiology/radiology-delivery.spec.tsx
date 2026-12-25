import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { RadiologyDashboard } from '@/components/radiology/radiology-dashboard';
import { RadiologyTotals } from '@/components/radiology/radiology-totals';
import { VisitScans } from '@/components/radiology/visit-scans';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { patientsApi } from '@/lib/patients/client';
import * as client from '@/lib/radiology/client';
import * as printer from '@/lib/radiology/print-report';
import type { SummaryResponse, VisitStudiesResponse } from '@/lib/radiology/types';

jest.mock('next/link', () => {
  return function Link({ href, children, ...props }: { href: string; children: ReactNode }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});
jest.mock('@/lib/radiology/client');
jest.mock('@/lib/radiology/print-report');
jest.mock('@/lib/patients/client', () => ({
  ...jest.requireActual('@/lib/patients/client'),
  patientsApi: jest.fn(),
}));

const api = jest.mocked(client);
const print = jest.mocked(printer);
const scans = staffCopy.radiology.visitScans;
const totalsCopy = staffCopy.radiology.totals;
const home = staffCopy.radiology.home;

const visit = (over: Partial<VisitStudiesResponse> = {}): VisitStudiesResponse => ({
  items: [
    {
      id: 's1',
      code: 'XR-CHEST',
      name: 'X-ray chest PA view',
      modality: 'XRAY',
      status: 'REPORTED',
      doneAt: '2026-12-16T05:00:00.000Z',
      reportedAt: '2026-12-16T06:00:00.000Z',
      report: {
        id: 'r1',
        version: 1,
        format: 'PDF',
        contentType: 'application/pdf',
        sizeBytes: 900,
        createdAt: '2026-12-16T06:00:00.000Z',
        lastSharedAt: null,
      },
    },
    {
      id: 's2',
      code: 'USG-ABD',
      name: 'Ultrasound abdomen',
      modality: 'USG',
      status: 'DONE',
      doneAt: '2026-12-16T05:30:00.000Z',
      reportedAt: null,
      report: null,
    },
  ],
  ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
});

describe("the doctor's scan reports on a visit", () => {
  it('lists each scan with its step; a report opens from a link with no token, one without a report says it is not ready', () => {
    render(<VisitScans visitId="v1" initial={visit()} />);
    expect(screen.getByText('X-ray chest PA view')).toBeTruthy();
    expect(screen.getByText(staffCopy.radiology.studyStatus.REPORTED!)).toBeTruthy();
    // a real button: it opens the report route in a new tab; no token is in the address
    const opened = jest.spyOn(window, 'open').mockReturnValue(null);
    fireEvent.click(screen.getByRole('button', { name: /Open the report of X-ray chest PA view/ }));
    expect(opened).toHaveBeenCalledWith(
      '/api/staff/radiology/reports/r1/file',
      '_blank',
      'noopener,noreferrer',
    );
    expect(String(opened.mock.calls[0]![0])).not.toMatch(/token|bearer/i);
    opened.mockRestore();
    expect(screen.getByText(scans.waiting)).toBeTruthy();
  });

  it('a Word report offers Download, not Open', () => {
    const data = visit();
    data.items[0]!.report!.format = 'DOCX';
    render(<VisitScans visitId="v1" initial={data} />);
    expect(screen.getByRole('button', { name: /Download the report of/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Open the report of/ })).toBeNull();
  });

  it('a doctor (no sending permission) sees no send button and learns nothing about the phone', () => {
    render(<VisitScans visitId="v1" initial={visit()} />);
    expect(screen.queryByRole('button', { name: /WhatsApp/ })).toBeNull();
    expect(screen.queryByText(scans.noPhone)).toBeNull();
  });

  it('a person who may send sees the button; it sends, says so, and is off when the patient has no phone', async () => {
    api.shareReport.mockResolvedValue({
      ok: true,
      data: { id: 'x', reportId: 'r1', channel: 'WHATSAPP', status: 'SENT', sentAt: 'now' },
    });
    jest
      .mocked(patientsApi)
      .mockResolvedValue({ ok: true, data: visit({ patientHasPhone: true }) } as never);
    const { unmount } = render(
      <VisitScans visitId="v1" initial={visit({ patientHasPhone: true })} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /WhatsApp/ }));
    await waitFor(() => expect(screen.getByText(scans.sent)).toBeTruthy());
    expect(api.shareReport).toHaveBeenCalledWith('r1');
    unmount();
    render(<VisitScans visitId="v2" initial={visit({ patientHasPhone: false })} />);
    expect((screen.getByRole('button', { name: /WhatsApp/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(scans.noPhone)).toBeTruthy();
  });

  it('shows the calm refusal when the report was just sent', async () => {
    api.shareReport.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'RADIOLOGY_CONFLICT',
      reason: 'SHARE_TOO_SOON',
    } as never);
    render(<VisitScans visitId="v1" initial={visit({ patientHasPhone: true })} />);
    fireEvent.click(screen.getByRole('button', { name: /WhatsApp/ }));
    await waitFor(() =>
      expect(screen.getByText(staffCopy.radiology.errors.conflicts.SHARE_TOO_SOON!)).toBeTruthy(),
    );
  });

  it('prints the copy of the report through the one print helper (a PDF, a typed report or a Word file)', async () => {
    print.printReportCopy.mockResolvedValue('printed');
    const data = visit();
    render(<VisitScans visitId="v1" initial={data} />);
    fireEvent.click(screen.getByRole('button', { name: /Print the report/ }));
    await waitFor(() =>
      expect(print.printReportCopy).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'r1', format: 'PDF' }),
      ),
    );
  });

  it('says a Word report is downloaded, and shows an error when the print failed', async () => {
    print.printReportCopy.mockResolvedValueOnce('word');
    render(<VisitScans visitId="v1" initial={visit()} />);
    fireEvent.click(screen.getByRole('button', { name: /Print the report/ }));
    expect(await screen.findByText(scans.printWord)).toBeTruthy();
    print.printReportCopy.mockResolvedValueOnce('failed');
    fireEvent.click(screen.getByRole('button', { name: /Print the report/ }));
    expect(await screen.findByText(scans.printFailed)).toBeTruthy();
  });

  it('marks a report the doctor has not opened yet as New, and a typed report opens in the browser', () => {
    const data = visit();
    data.items[0]!.report = { ...data.items[0]!.report!, format: 'TYPED', unseen: true };
    render(<VisitScans visitId="v1" initial={data} />);
    expect(screen.getByText(scans.newBadge)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open the report of/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Download the report of/ })).toBeNull();
  });

  it('shows an error with a retry when the list could not be loaded', () => {
    render(<VisitScans visitId="v1" initial={null} />);
    expect(screen.getByText(scans.loadError, { exact: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: scans.retry })).toBeTruthy();
  });
});

describe('the Radiology dashboard blocks of R6/R7', () => {
  it("draws today's money only when the API sent the totals block, and never invents one", () => {
    const { rerender } = render(
      <RadiologyDashboard
        data={{
          work: { toScan: 2, inProgress: 1, toReport: 4, reportedToday: 3 },
          totals: {
            range: { from: '2026-12-16', to: '2026-12-16', timezone: 'Asia/Kolkata' },
            totals: {
              scans: 7,
              billedPaise: 350_000,
              refundedPaise: 0,
              netPaise: 350_000,
              done: 3,
              reported: 2,
            },
          },
        }}
        permissions={['radiology.reports.read', 'radiology.worklist.read']}
      />,
    );
    expect(screen.getByText(home.totals.title)).toBeTruthy();
    expect(screen.getAllByText(formatPaise(350_000)).length).toBeGreaterThan(0);
    expect(screen.getByText(home.work.reportedToday)).toBeTruthy();
    expect(screen.getByRole('link', { name: home.totals.open }).getAttribute('href')).toBe(
      '/app/radiology/totals',
    );
    rerender(
      <RadiologyDashboard
        data={{ work: { toScan: 2, inProgress: 1, toReport: 4, reportedToday: 3 } }}
        permissions={['radiology.worklist.read']}
      />,
    );
    expect(screen.queryByText(home.totals.title)).toBeNull();
    expect(screen.queryByText(formatPaise(350_000))).toBeNull();
  });
});

const summary = (over: Partial<SummaryResponse> = {}): SummaryResponse => ({
  range: { from: '2026-11-17', to: '2026-12-16', timezone: 'Asia/Kolkata' },
  totals: {
    scans: 4,
    billedPaise: 210_000,
    refundedPaise: 10_000,
    netPaise: 200_000,
    done: 2,
    reported: 1,
  },
  byModality: [
    { modality: 'XRAY', scans: 3, billedPaise: 120_000 },
    { modality: 'USG', scans: 1, billedPaise: 90_000 },
  ],
  topScans: [
    {
      code: 'XR-CHEST',
      name: 'X-ray chest PA view',
      modality: 'XRAY',
      scans: 3,
      billedPaise: 120_000,
    },
  ],
  turnaround: { sampleSize: 2, billedToDoneMinutes: 95, doneToReportedMinutes: 30 },
  waiting: { toScan: 2, inProgress: 0, toReport: 1 },
  lowStock: [],
  ...over,
});

describe('the Radiology totals page', () => {
  it('shows the real figures, the kinds, the turnaround and the Excel link for the range', () => {
    render(<RadiologyTotals initial={summary()} initialError={null} />);
    expect(screen.getByText(formatPaise(210_000))).toBeTruthy();
    expect(screen.getByText(formatPaise(10_000))).toBeTruthy();
    expect(screen.getByText(staffCopy.radiology.modalities.XRAY!)).toBeTruthy();
    expect(screen.getByText('1 h 35 min')).toBeTruthy();
    expect(screen.getByText('30 min')).toBeTruthy();
    expect(screen.getByRole('link', { name: totalsCopy.export }).getAttribute('href')).toBe(
      '/api/staff/radiology/reports/summary/export?from=2026-11-17&to=2026-12-16',
    );
    expect(screen.getByText(totalsCopy.stockNone)).toBeTruthy();
  });

  it('asks again for the chosen range, and shows the calm sentence for a refused range', async () => {
    api.loadSummary.mockResolvedValueOnce({
      ok: false,
      status: 400,
      code: 'RADIOLOGY_INVALID',
      reason: 'RANGE_TOO_LONG',
    } as never);
    render(<RadiologyTotals initial={summary()} initialError={null} />);
    fireEvent.click(screen.getByRole('button', { name: totalsCopy.show }));
    await waitFor(() =>
      expect(api.loadSummary).toHaveBeenCalledWith({ from: '2026-11-17', to: '2026-12-16' }),
    );
    await waitFor(() =>
      expect(screen.getByText(staffCopy.radiology.errors.reasons.RANGE_TOO_LONG!)).toBeTruthy(),
    );
  });

  it('says so when nothing was billed, and shows a retry when the page could not load', () => {
    const empty = summary({
      totals: { scans: 0, billedPaise: 0, refundedPaise: 0, netPaise: 0, done: 0, reported: 0 },
      byModality: [],
      topScans: [],
      turnaround: { sampleSize: 0, billedToDoneMinutes: null, doneToReportedMinutes: null },
    });
    const { unmount } = render(<RadiologyTotals initial={empty} initialError={null} />);
    expect(screen.getByText(totalsCopy.empty)).toBeTruthy();
    expect(screen.getAllByText(totalsCopy.noData).length).toBe(2);
    unmount();
    render(<RadiologyTotals initial={null} initialError={null} />);
    expect(screen.getByText(totalsCopy.loadError)).toBeTruthy();
  });
});

it('does not call a range empty when it has only inpatient scans', () => {
  const none = summary({
    totals: {
      scans: 0,
      billedPaise: 0,
      refundedPaise: 0,
      netPaise: 0,
      done: 0,
      reported: 0,
    },
    byModality: [],
    topScans: [],
  });
  const { rerender } = render(
    <RadiologyTotals
      initial={{ ...none, inpatient: { scans: 2, done: 1, reported: 0 } }}
      initialError={null}
    />,
  );
  expect(screen.queryByText(totalsCopy.empty)).toBeNull();
  expect(screen.queryByText(totalsCopy.kindsTitle)).toBeNull();
  rerender(<RadiologyTotals key="none" initial={none} initialError={null} />);
  expect(screen.getByText(totalsCopy.empty)).toBeTruthy();
});
