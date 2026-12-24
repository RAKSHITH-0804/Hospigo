import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PatientRecord } from '@/components/patients/patient-record';
import { VisitsPanel } from '@/components/opd/visit-lists';
import { PatientReportsPanel } from '@/components/radiology/patient-reports-panel';
import { staffCopy } from '@/config/staff-copy';
import type { VisitListResponse, VisitView } from '@/lib/opd/types';
import { patientsApi } from '@/lib/patients/client';
import type { PatientDetail } from '@/lib/patients/types';
import type { VisitSummary } from '@/lib/patients/visit-summary';
import * as printer from '@/lib/radiology/print-report';
import * as actions from '@/lib/radiology/report-actions';
import type { PatientReportItem, PatientReportsTabData } from '@/lib/radiology/types';

jest.mock('next/link', () => {
  return function Link({ href, children, ...props }: { href: string; children: ReactNode }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});
jest.mock('@/lib/radiology/print-report');
jest.mock('@/lib/radiology/report-actions');
jest.mock('@/lib/patients/client', () => ({
  ...jest.requireActual('@/lib/patients/client'),
  patientsApi: jest.fn(),
}));

const print = jest.mocked(printer);
const reportActions = jest.mocked(actions);
const api = jest.mocked(patientsApi);
const reportCopy = staffCopy.radiology.patientReports;
const summaryCopy = staffCopy.opd.consultationSummary;

const patient: PatientDetail = {
  id: 'p1',
  uhid: 'NAND0042',
  name: 'Savitha Rao',
  gender: 'F',
  dateOfBirth: '1984-03-09T00:00:00.000Z',
  ageYears: 42,
  dobIsEstimated: false,
  phone: '+919845012345',
  email: null,
  addressStreet: null,
  addressCross: null,
  addressArea: null,
  addressCity: null,
  addressState: null,
  addressPincode: null,
  registeredBranchId: 'b1',
  isActive: true,
  customFieldValues: [],
};

const scan = (over: Partial<PatientReportItem> = {}): PatientReportItem => ({
  id: 's1',
  code: 'XR-CHEST',
  name: 'X-ray chest',
  modality: 'XRAY',
  status: 'REPORTED',
  emergency: false,
  orderedAt: '2026-12-10T09:00:00.000Z',
  reportedAt: '2026-12-10T11:30:00.000Z',
  doctorName: 'Dr. Vinayak Hegde',
  orderType: 'NEW',
  report: {
    id: 'r1',
    version: 2,
    format: 'PDF',
    contentType: 'application/pdf',
    sizeBytes: 1200,
    createdAt: '2026-12-10T11:30:00.000Z',
  },
  ...over,
});

const okTab = (items: PatientReportItem[]): PatientReportsTabData => ({
  status: 'ok',
  data: { items, total: items.length, page: 1, pageSize: 10 },
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('patient page: the Reports tab', () => {
  it('is absent when no reports tab is given (Radiology off, or no right to read reports)', () => {
    render(<PatientRecord patient={patient} canWrite={false} />);
    expect(screen.queryByRole('tab', { name: staffCopy.patients.record.tabReports })).toBeNull();
  });

  it('is there beside Bills when the page gives it, and opens on its own address', () => {
    render(
      <PatientRecord
        patient={patient}
        canWrite={false}
        reportsTab={okTab([scan()])}
        initialTab="reports"
      />,
    );
    const tab = screen.getByRole('tab', { name: staffCopy.patients.record.tabReports });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('X-ray chest')).toBeTruthy();
  });

  it('an address that asks for the Reports tab without the tab falls back to the Overview', () => {
    render(<PatientRecord patient={patient} canWrite={false} initialTab="reports" />);
    expect(
      screen
        .getByRole('tab', { name: staffCopy.patients.record.tabOverview })
        .getAttribute('aria-selected'),
    ).toBe('true');
  });
});

describe('PatientReportsPanel', () => {
  const hrefFor = (page: number) => `/app/patients/p1?tab=reports&rp=${page}`;

  it('lists scan, date, doctor, status and the report actions; a walk-in shows no doctor; an emergency is tagged', () => {
    render(
      <PatientReportsPanel
        hrefFor={hrefFor}
        tab={okTab([
          scan(),
          scan({
            id: 's2',
            name: 'CT brain',
            doctorName: null,
            emergency: true,
            orderType: 'SCAN_ORDER',
            report: null,
            status: 'BILLED',
            reportedAt: null,
          }),
        ])}
      />,
    );
    const rows = screen.getAllByRole('row');
    const first = within(rows[1]!);
    expect(first.getByText('Dr. Vinayak Hegde')).toBeTruthy();
    expect(first.getByText(staffCopy.radiology.studyStatus.REPORTED!)).toBeTruthy();
    expect(first.getByText('10 Dec 2026')).toBeTruthy();
    expect(first.getByRole('button', { name: /Open the report of X-ray chest/ })).toBeTruthy();
    expect(first.getByRole('button', { name: /Print the report of X-ray chest/ })).toBeTruthy();
    const second = within(rows[2]!);
    expect(second.getByText(reportCopy.walkIn)).toBeTruthy();
    expect(second.getByText(reportCopy.emergency)).toBeTruthy();
    expect(second.getByText(reportCopy.reportNotReady)).toBeTruthy();
    // no report, no button
    expect(second.queryByRole('button')).toBeNull();
  });

  it('Open opens a PDF; a Word report downloads; Print copy prints it', async () => {
    print.printReportCopy.mockResolvedValue('printed');
    render(
      <PatientReportsPanel
        hrefFor={hrefFor}
        tab={okTab([
          scan(),
          scan({
            id: 's3',
            name: 'MRI knee',
            report: {
              id: 'r3',
              version: 1,
              format: 'DOCX',
              contentType: null,
              sizeBytes: 9,
              createdAt: '2026-12-11T10:00:00.000Z',
            },
          }),
        ])}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Open the report of X-ray chest/ }));
    expect(reportActions.openReportFile).toHaveBeenCalledWith('r1');
    fireEvent.click(screen.getByRole('button', { name: /Download the report of MRI knee/ }));
    expect(reportActions.downloadReportFile).toHaveBeenCalledWith('r3');
    fireEvent.click(screen.getByRole('button', { name: /Print the report of X-ray chest/ }));
    await waitFor(() => expect(print.printReportCopy).toHaveBeenCalledWith(scan().report));
  });

  it('says so for a Word copy and for a print that failed', async () => {
    print.printReportCopy.mockResolvedValueOnce('word').mockResolvedValueOnce('failed');
    render(<PatientReportsPanel hrefFor={hrefFor} tab={okTab([scan()])} />);
    const button = screen.getByRole('button', { name: /Print the report of X-ray chest/ });
    fireEvent.click(button);
    expect(await screen.findByText(staffCopy.radiology.visitScans.printWord)).toBeTruthy();
    fireEvent.click(button);
    expect(await screen.findByText(staffCopy.radiology.visitScans.printFailed)).toBeTruthy();
  });

  it('empty, refused and failed states say what happened; a second page links to the next page', () => {
    const empty = render(<PatientReportsPanel hrefFor={hrefFor} tab={okTab([])} />);
    expect(screen.getByText(reportCopy.emptyTitle)).toBeTruthy();
    empty.unmount();
    const refused = render(<PatientReportsPanel hrefFor={hrefFor} tab={{ status: 'noAccess' }} />);
    expect(screen.getByText(reportCopy.noAccessTitle)).toBeTruthy();
    refused.unmount();
    const failed = render(
      <PatientReportsPanel hrefFor={hrefFor} tab={{ status: 'error', message: 'Try again' }} />,
    );
    expect(screen.getByText(reportCopy.loadErrorTitle)).toBeTruthy();
    failed.unmount();
    render(
      <PatientReportsPanel
        hrefFor={hrefFor}
        tab={{ status: 'ok', data: { items: [scan()], total: 12, page: 1, pageSize: 10 } }}
      />,
    );
    expect(screen.getByRole('link', { name: staffCopy.opd.tabs.next }).getAttribute('href')).toBe(
      '/app/patients/p1?tab=reports&rp=2',
    );
  });
});

function visitRow(over: Partial<VisitView> = {}): VisitView {
  return {
    id: 'v1',
    status: 'COMPLETED',
    visitType: 'NEW',
    visitDate: '2026-12-10',
    branch: { id: 'br1', name: 'Hubballi Main' },
    patient: {
      id: 'p1',
      uhid: 'NAND0042',
      name: 'Savitha Rao',
      gender: 'F',
      dobIsEstimated: false,
      ageYears: 42,
      age: { years: 42, months: 0, days: 0 },
    },
    doctor: { id: 'd1', code: 'DR001', name: 'Dr. Vinayak Hegde' },
    previousVisitId: null,
    token: { date: '2026-12-10', no: 7, label: 'T7' },
    queuedAt: '2026-12-10T09:00:01.000Z',
    createdAt: '2026-12-10T09:00:00.000Z',
    ...over,
  };
}

const list = (items: VisitView[]): VisitListResponse => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 10,
});

const summaryOf = (over: Partial<VisitSummary> = {}): VisitSummary => ({
  visitId: 'v1',
  visitDate: '2026-12-10',
  visitType: 'NEW',
  previousVisitId: null,
  branch: { id: 'br1', name: 'Hubballi Main' },
  doctor: { id: 'd1', name: 'Dr. Vinayak Hegde' },
  receptionSymptoms: 'Cough for three days',
  consultation: {
    complaints: 'Dry cough, mild fever',
    diagnosis: 'Viral bronchitis',
    advice: null,
    followUpDate: null,
    amended: false,
  },
  prescription: [
    {
      medicineName: 'Tab Paracetamol 500 mg',
      dose: '1 tablet',
      frequency: 'twice a day',
      duration: '3 days',
    },
  ],
  tests: [{ name: 'X-ray chest', status: 'BILLED' }],
  ink: {
    advice: {
      v: 1,
      width: 800,
      height: 600,
      lineHeight: 52,
      strokes: [
        {
          pts: [
            [10, 20, 0.5, 0],
            [60, 30, 0.6, 10],
          ],
        },
      ],
    },
  },
  ...over,
});

describe('Visits tab: the Consultation column', () => {
  const hrefFor = (page: number) => `?vp=${page}`;
  const header = summaryCopy.caption;

  it('is shown after Symptoms only to a person with the right, and only a completed visit has a View button', () => {
    const rows = [
      visitRow({ receptionSymptoms: 'Cough' }),
      visitRow({ id: 'v2', status: 'WAITING', visitType: 'NEW' }),
      visitRow({ id: 'v3', visitType: 'SCAN_ORDER', doctor: null, token: null }),
    ];
    const withRight = render(
      <VisitsPanel
        tab={{ status: 'ok', data: list(rows) }}
        hrefFor={hrefFor}
        canSeeReceipt={false}
        canSeeConsultation
        patientId="p1"
      />,
    );
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers.indexOf(header)).toBe(headers.indexOf(staffCopy.opd.symptoms.colSymptoms) + 1);
    // a completed visit has View; a waiting visit and a scan order have none; the scan order is tagged
    expect(screen.getAllByRole('button', { name: /View the consultation/ })).toHaveLength(1);
    expect(screen.getByText(staffCopy.opd.tabs.typeScanOrder)).toBeTruthy();
    withRight.unmount();
    render(
      <VisitsPanel
        tab={{ status: 'ok', data: list(rows) }}
        hrefFor={hrefFor}
        canSeeReceipt={false}
        patientId="p1"
      />,
    );
    expect(screen.queryByText(header)).toBeNull();
    expect(screen.queryByRole('button', { name: /View the consultation/ })).toBeNull();
  });

  it('View loads the summary only when pressed and shows symptoms, diagnosis, prescription, tests and the pen writing', async () => {
    api.mockResolvedValue({ ok: true, data: summaryOf() });
    render(
      <VisitsPanel
        tab={{ status: 'ok', data: list([visitRow()]) }}
        hrefFor={hrefFor}
        canSeeReceipt={false}
        canSeeConsultation
        patientId="p1"
      />,
    );
    expect(api).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /View the consultation of/ }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText('Viral bronchitis')).toBeTruthy());
    expect(api).toHaveBeenCalledWith('/api/staff/patients/p1/visits/v1/summary');
    expect(within(dialog).getByText('Dry cough, mild fever')).toBeTruthy();
    expect(within(dialog).getByText('Cough for three days')).toBeTruthy();
    expect(
      within(dialog).getByText('Tab Paracetamol 500 mg · 1 tablet · twice a day · 3 days'),
    ).toBeTruthy();
    expect(within(dialog).getByText(/X-ray chest · Billed/)).toBeTruthy();
    // the pen writing is drawn from its strokes
    expect(within(dialog).getByRole('img', { name: /Handwritten advice/ })).toBeTruthy();
  });

  it('a Report review visit is named as such, and a refused read says so', async () => {
    api.mockResolvedValueOnce({
      ok: true,
      data: summaryOf({ visitType: 'REPORT_REVIEW', ink: {} }),
    });
    const first = render(
      <VisitsPanel
        tab={{ status: 'ok', data: list([visitRow({ visitType: 'REPORT_REVIEW', token: null })]) }}
        hrefFor={hrefFor}
        canSeeReceipt={false}
        canSeeConsultation
        patientId="p1"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /View the consultation of/ }));
    expect(await screen.findByText(/Report review of an earlier visit/)).toBeTruthy();
    first.unmount();
    api.mockResolvedValueOnce({ ok: false, status: 403, code: 'FORBIDDEN' });
    render(
      <VisitsPanel
        tab={{ status: 'ok', data: list([visitRow()]) }}
        hrefFor={hrefFor}
        canSeeReceipt={false}
        canSeeConsultation
        patientId="p1"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /View the consultation of/ }));
    expect(await screen.findByText(summaryCopy.notAvailable)).toBeTruthy();
  });
});
