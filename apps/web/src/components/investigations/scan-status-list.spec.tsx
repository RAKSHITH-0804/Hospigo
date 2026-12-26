import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ScanStatusList } from '@/components/investigations/scan-status-list';
import { staffCopy } from '@/config/staff-copy';
import type { ScanStatusResponse, ScanStatusRow } from '@/lib/radiology/types';

const listScanStatus = jest.fn();
const printReportCopy = jest.fn();
jest.mock('@/lib/radiology/client', () => ({
  listScanStatus: (...args: unknown[]) => listScanStatus(...args),
}));
jest.mock('@/lib/radiology/print-report', () => ({
  printReportCopy: (...args: unknown[]) => printReportCopy(...args),
}));
jest.mock('next/link', () => {
  return function Link({ href, children, ...props }: { href: string; children: ReactNode }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

const copy = staffCopy.investigations.status;

const row = (over: Partial<ScanStatusRow> = {}): ScanStatusRow => ({
  id: 's1',
  visitId: 'v1',
  token: 'T12',
  patient: { id: 'p1', uhid: 'UH-0001', name: 'Meena Shetty' },
  doctorName: 'Dr. Vinayak Hegde',
  scan: 'X-ray chest PA view',
  modality: 'XRAY',
  emergency: false,
  status: 'BILLED',
  billedAt: '2026-12-16T05:30:00.000Z',
  startedAt: null,
  doneAt: null,
  reportedAt: null,
  report: null,
  delivery: null,
  ...over,
});
const page = (items: ScanStatusRow[]): ScanStatusResponse => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 25,
  doctors: [{ id: 'd1', name: 'Dr. Vinayak Hegde' }],
});

beforeEach(() => {
  jest.resetAllMocks();
  listScanStatus.mockResolvedValue({ ok: true, data: page([]) });
});

describe('Investigations, Scan status (read-only)', () => {
  const reported = row({
    id: 's2',
    status: 'REPORTED',
    reportedAt: '2026-12-16T08:00:00.000Z',
    report: { id: 'r1', version: 1, format: 'PDF' },
    delivery: { sent: false, at: null, reason: 'NO_SENDER' },
  });

  it('a Report review button shows on a reported scan only with the permission, never on a scan with no report yet', () => {
    const reviewCopy = staffCopy.opd.reportReview;
    const { unmount } = render(
      <ScanStatusList
        initial={page([row(), reported])}
        initialErrorCode={null}
        canOpenReport
        canRaiseReportReview
      />,
    );
    // one button: on the reported scan only
    expect(screen.getAllByRole('button', { name: reviewCopy.open })).toHaveLength(1);
    unmount();
    render(
      <ScanStatusList initial={page([row(), reported])} initialErrorCode={null} canOpenReport />,
    );
    expect(screen.queryByRole('button', { name: reviewCopy.open })).toBeNull();
  });

  it('Started, Done and Reported are highlighted labels, each on its own line with its time; the Token column is gone when no scan has a token', () => {
    const { container } = render(
      <ScanStatusList
        initial={page([
          row({
            token: null,
            status: 'REPORTED',
            startedAt: '2026-12-16T05:40:00.000Z',
            doneAt: '2026-12-16T06:10:00.000Z',
            reportedAt: '2026-12-16T08:00:00.000Z',
          }),
        ])}
        initialErrorCode={null}
        canOpenReport
      />,
    );
    const lines = container.querySelectorAll('.scan-times .scan-times-line');
    // design v1: the Times column is never hidden, so the three lines show once (no copy under Status)
    expect(lines.length).toBe(3);
    const first = [...lines].slice(0, 3);
    expect(
      first.map((l) => l.querySelector('.ui-badge, [class*=badge], span')?.textContent),
    ).toEqual([copy.times.started, copy.times.done, copy.times.reported]);
    expect(screen.queryByRole('columnheader', { name: copy.columns.token })).toBeNull();
  });

  it('shows the step, the doctor and why a report did not reach the patient, with no scan action', () => {
    render(
      <ScanStatusList initial={page([row(), reported])} initialErrorCode={null} canOpenReport />,
    );
    expect(screen.getAllByText('Meena Shetty').length).toBe(2);
    expect(screen.getAllByText(copy.steps.BILLED!).length).toBeGreaterThan(0);
    expect(screen.getByText(copy.noReport)).toBeTruthy();
    expect(screen.getByText(copy.notSent)).toBeTruthy();
    expect(screen.getByText(new RegExp(copy.reasons.NO_SENDER!))).toBeTruthy();
    // nothing that starts, finishes or changes a scan
    expect(
      screen.queryByRole('button', { name: /^(start|complete|upload|send|type)/i }),
    ).toBeNull();
  });

  it('a walk-in scan shows no doctor name but the Walk-in word, and an emergency scan is tagged', () => {
    render(
      <ScanStatusList
        initial={page([row({ doctorName: null, emergency: true, token: null })])}
        initialErrorCode={null}
        canOpenReport
      />,
    );
    expect(screen.getByText(staffCopy.investigations.scanOrder.walkIn)).toBeTruthy();
    expect(screen.getByText(staffCopy.investigations.scanOrder.emergency)).toBeTruthy();
    expect(screen.queryByText('Dr. Vinayak Hegde', { selector: 'td' })).toBeNull();
  });

  it('opens the report and prints a copy only for a person who may read reports', () => {
    const { unmount } = render(
      <ScanStatusList initial={page([reported])} initialErrorCode={null} canOpenReport />,
    );
    expect(screen.getByText(copy.openReport)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Print a copy/ })).toBeTruthy();
    unmount();
    render(
      <ScanStatusList initial={page([reported])} initialErrorCode={null} canOpenReport={false} />,
    );
    expect(screen.queryByText(copy.openReport)).toBeNull();
    expect(screen.queryByRole('button', { name: /Print a copy/ })).toBeNull();
  });

  it('asks the API for the chip, the doctor and the sort the person chose', async () => {
    render(<ScanStatusList initial={page([row()])} initialErrorCode={null} canOpenReport />);
    fireEvent.click(screen.getByRole('button', { name: copy.sortDateLabel }));
    await waitFor(() =>
      expect(listScanStatus).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'asc' })),
    );
    fireEvent.click(screen.getByRole('button', { name: copy.filters.reported }));
    await waitFor(() =>
      expect(listScanStatus).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'REPORTED', sort: 'asc', page: 1 }),
      ),
    );
  });

  it('shows one plain message and a retry when the list cannot be loaded', () => {
    render(<ScanStatusList initial={null} initialErrorCode="UNAVAILABLE" canOpenReport />);
    expect(screen.getByRole('button')).toBeTruthy();
  });

  it('keeps the section tabs on screen when the list cannot be loaded', () => {
    render(
      <ScanStatusList
        tabs={<nav aria-label="sections" />}
        initial={null}
        initialErrorCode="UNAVAILABLE"
        canOpenReport
      />,
    );
    expect(screen.getByRole('navigation', { name: 'sections' })).toBeTruthy();
  });
});
