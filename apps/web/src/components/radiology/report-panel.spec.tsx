import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReportPanel, type ReportRights } from '@/components/radiology/report-panel';
import { RadiologyWorklist } from '@/components/radiology/radiology-worklist';
import { staffCopy } from '@/config/staff-copy';
import * as client from '@/lib/radiology/client';
import * as printer from '@/lib/radiology/print-report';
import * as uploads from '@/lib/radiology/upload-client';
import type { StudiesResponse, StudyDetail, StudyRow } from '@/lib/radiology/types';

jest.mock('@/lib/radiology/client');
jest.mock('@/lib/radiology/print-report');
jest.mock('@/lib/radiology/upload-client');

const api = jest.mocked(client);
const print = jest.mocked(printer);
const up = jest.mocked(uploads);
const rep = staffCopy.radiology.reports;

const NONE: ReportRights = {
  read: false,
  upload: false,
  version: false,
  type: false,
  share: false,
};
/** What the Technician template holds: read, first upload, new version, send; NOT typing. */
const TECH: ReportRights = { read: true, upload: true, version: true, type: false, share: true };
/** The Radiologist holds the technician's rights and types the report. */
const RADIOLOGIST: ReportRights = { ...TECH, type: true };

const study = (over: Partial<StudyRow> = {}): StudyRow => ({
  id: 's1',
  code: 'XR-CHEST',
  name: 'X-ray chest PA view',
  modality: 'XRAY',
  status: 'DONE',
  contrastPossible: false,
  contrastUsed: false,
  emergency: false,
  createdAt: '2026-12-16T05:00:00.000Z',
  startedAt: '2026-12-16T05:10:00.000Z',
  doneAt: '2026-12-16T05:20:00.000Z',
  reportedAt: null,
  patient: { id: 'p1', uhid: 'UH001', name: 'Meena Rao', gender: 'F' },
  doctorName: 'Dr Vinayak Hegde',
  technicianName: 'Kavitha Nayak',
  consentRecorded: false,
  report: null,
  ...over,
});
const reported = (format = 'PDF'): StudyRow =>
  study({ status: 'REPORTED', report: { id: 'r1', version: 1, format } });
const detail = (row: StudyRow): StudyDetail => ({ ...row, usage: [] });

beforeEach(() => {
  jest.resetAllMocks();
  // the panel reads the scan once to show whether the report reached the patient
  api.loadStudy.mockResolvedValue({ ok: true, data: { ...detail(study()), delivery: null } });
});

describe('the report part of a finished scan', () => {
  it('a technician sees no report yet and can upload the file, but cannot type', () => {
    render(<ReportPanel study={study()} rights={TECH} onChanged={() => undefined} />);
    expect(screen.getByText(rep.panelNone)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Upload the report of Meena Rao/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Type the report of/ })).toBeNull();
  });

  it('a radiologist can type the first report; the text goes to the API and the scan is read again', async () => {
    api.saveTypedReport.mockResolvedValue({
      ok: true,
      data: {
        report: {
          id: 'r9',
          version: 1,
          format: 'TYPED',
          contentType: null,
          sizeBytes: null,
          originalFilename: null,
          isCurrent: true,
          reason: null,
          uploadedBy: { id: 'u1', name: 'Dr Anitha Rao' },
          createdAt: '2026-12-16T06:00:00.000Z',
        },
        studyStatus: 'REPORTED',
        delivery: { status: 'SENT' },
      },
    });
    const after = study({ status: 'REPORTED', report: { id: 'r9', version: 1, format: 'TYPED' } });
    api.loadStudy.mockResolvedValue({ ok: true, data: detail(after) });
    const changed = jest.fn();
    render(<ReportPanel study={study()} rights={RADIOLOGIST} onChanged={changed} />);
    fireEvent.click(screen.getByRole('button', { name: /Type the report of Meena Rao/ }));
    const save = screen.getByRole('button', { name: rep.saveTyped }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(rep.findingsLabel, { exact: false }), {
      target: { value: 'The lungs are clear.' },
    });
    fireEvent.change(screen.getByLabelText(rep.impressionLabel, { exact: false }), {
      target: { value: 'Normal chest.' },
    });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() =>
      expect(api.saveTypedReport).toHaveBeenCalledWith('s1', {
        findings: 'The lungs are clear.',
        impression: 'Normal chest.',
      }),
    );
    expect(await screen.findByText(new RegExp(rep.typedSaved))).toBeTruthy();
    expect(screen.getByText(new RegExp(rep.delivery.SENT!))).toBeTruthy();
    await waitFor(() =>
      expect(changed).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' })),
    );
    // the panel now shows the typed report as the current one
    expect(await screen.findByText(/Current report: version 1 · Typed/)).toBeTruthy();
  });

  it('after a save the line says what happened to the message: not sent for no phone, not sent for no sender', async () => {
    for (const status of ['NOT_SENT_NO_PHONE', 'NOT_SENT_NO_SENDER'] as const) {
      jest.resetAllMocks();
      api.saveTypedReport.mockResolvedValue({
        ok: true,
        data: {
          report: {
            id: 'r9',
            version: 1,
            format: 'TYPED',
            contentType: null,
            sizeBytes: null,
            originalFilename: null,
            isCurrent: true,
            reason: null,
            uploadedBy: { id: 'u1', name: 'x' },
            createdAt: '2026-12-16T06:00:00.000Z',
          },
          studyStatus: 'REPORTED',
          delivery: { status },
        },
      });
      api.loadStudy.mockResolvedValue({ ok: true, data: detail(reported('TYPED')) });
      const { unmount } = render(
        <ReportPanel study={study()} rights={RADIOLOGIST} onChanged={() => undefined} />,
      );
      fireEvent.click(screen.getByRole('button', { name: /Type the report of/ }));
      fireEvent.change(screen.getByLabelText(rep.findingsLabel, { exact: false }), {
        target: { value: 'a' },
      });
      fireEvent.change(screen.getByLabelText(rep.impressionLabel, { exact: false }), {
        target: { value: 'b' },
      });
      fireEvent.click(screen.getByRole('button', { name: rep.saveTyped }));
      expect(await screen.findByText(new RegExp(rep.delivery[status]!))).toBeTruthy();
      unmount();
    }
  });

  it('editing a typed report loads its text, needs a reason, and saves a new version', async () => {
    api.loadTypedReport.mockResolvedValue({
      ok: true,
      data: {
        report: {
          id: 'r1',
          version: 1,
          isCurrent: true,
          createdAt: '2026-12-16T06:00:00.000Z',
          findings: 'Old findings',
          impression: 'Old impression',
          reason: null,
        },
        radiologistName: 'Dr Anitha Rao',
        scan: { name: 'X-ray chest PA view', modality: 'XRAY', doneAt: null },
        patient: { uhid: 'UH001', name: 'Meena Rao', gender: 'F', ageYears: 40, age: null },
        doctorName: 'Dr Vinayak Hegde',
        branchName: 'Main',
        visitDate: '2026-12-16',
      },
    });
    api.editTypedReport.mockResolvedValue({
      ok: true,
      data: {
        report: {
          id: 'r2',
          version: 2,
          format: 'TYPED',
          contentType: null,
          sizeBytes: null,
          originalFilename: null,
          isCurrent: true,
          reason: 'Added a finding',
          uploadedBy: { id: 'u1', name: 'x' },
          createdAt: '2026-12-16T07:00:00.000Z',
        },
        studyStatus: 'REPORTED',
        delivery: { status: 'OFF' },
      },
    });
    api.loadStudy.mockResolvedValue({ ok: true, data: detail(reported('TYPED')) });
    render(
      <ReportPanel study={reported('TYPED')} rights={RADIOLOGIST} onChanged={() => undefined} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Edit the typed report of Meena Rao/ }));
    expect(
      ((await screen.findByLabelText(rep.findingsLabel, { exact: false })) as HTMLTextAreaElement)
        .value,
    ).toBe('Old findings');
    expect(
      (screen.getByLabelText(rep.impressionLabel, { exact: false }) as HTMLTextAreaElement).value,
    ).toBe('Old impression');
    const save = screen.getByRole('button', { name: rep.saveTypedEdit }) as HTMLButtonElement;
    // a reason is needed for a new version
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(rep.typedReasonLabel, { exact: false }), {
      target: { value: 'Added a finding' },
    });
    fireEvent.change(screen.getByLabelText(rep.findingsLabel, { exact: false }), {
      target: { value: 'New findings' },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(api.editTypedReport).toHaveBeenCalledWith('s1', {
        findings: 'New findings',
        impression: 'Old impression',
        reason: 'Added a finding',
      }),
    );
    expect(await screen.findByText(new RegExp(rep.delivery.OFF!))).toBeTruthy();
  });

  it('a technician can open, print, download and send the report and upload a new version, but cannot type or edit it', async () => {
    print.printReportCopy.mockResolvedValue('printed');
    api.shareReport.mockResolvedValue({
      ok: true,
      data: {
        id: 'x',
        reportId: 'r1',
        channel: 'WHATSAPP',
        status: 'SENT',
        sentAt: '2026-12-16T08:00:00.000Z',
      },
    });
    render(<ReportPanel study={reported('TYPED')} rights={TECH} onChanged={() => undefined} />);
    // every item is a real button (no links), in three labelled groups, each with a one-line hint
    expect(screen.queryByRole('link')).toBeNull();
    for (const [heading, hint] of [
      [rep.groupView, rep.groupViewHint],
      [rep.groupPrint, rep.groupPrintHint],
      [rep.groupChange, rep.groupChangeHint],
    ] as const) {
      const group = screen.getByRole('group', { name: heading });
      expect(group.textContent).toContain(hint);
    }
    const view = screen.getByRole('group', { name: rep.groupView });
    // approved design: Open is the main action in the foot, Download stays in the View row
    expect(view.querySelectorAll('button')).toHaveLength(1);
    expect(
      screen
        .getByRole('button', { name: /Open the report of Meena Rao/ })
        .closest('.form-actions-footer'),
    ).toBeTruthy();
    const opened = jest.spyOn(window, 'open').mockReturnValue(null);
    fireEvent.click(screen.getByRole('button', { name: /Open the report of Meena Rao/ }));
    expect(opened).toHaveBeenCalledWith(
      '/api/staff/radiology/reports/r1/file',
      '_blank',
      'noopener,noreferrer',
    );
    const clicked = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: /Download the report of Meena Rao/ }));
    expect(clicked).toHaveBeenCalledTimes(1);
    opened.mockRestore();
    clicked.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: /Print the report of Meena Rao/ }));
    await waitFor(() =>
      expect(print.printReportCopy).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'r1', format: 'TYPED' }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /Tell Meena Rao on WhatsApp/ }));
    await waitFor(() => expect(api.shareReport).toHaveBeenCalledWith('r1'));
    expect(screen.getByRole('button', { name: /Upload a new version of the report/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Edit the typed report of/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Type the report of/ })).toBeNull();
  });

  it('a technician uploads a new version with a reason through the file form', async () => {
    up.replaceReport.mockResolvedValue({
      ok: true,
      data: {
        report: {
          id: 'r2',
          version: 2,
          format: 'PDF',
          contentType: 'application/pdf',
          sizeBytes: 10,
          originalFilename: 'a.pdf',
          isCurrent: true,
          reason: 'Radiologist corrected the file',
          uploadedBy: { id: 'u2', name: 'Kavitha Nayak' },
          createdAt: '2026-12-16T07:00:00.000Z',
        },
        studyStatus: 'REPORTED',
        delivery: { status: 'NOT_SENT_NO_PHONE' },
      },
    });
    api.loadStudy.mockResolvedValue({ ok: true, data: detail(reported()) });
    render(<ReportPanel study={reported()} rights={TECH} onChanged={() => undefined} />);
    fireEvent.click(
      screen.getByRole('button', { name: /Upload a new version of the report of Meena Rao/ }),
    );
    const file = new File(['%PDF-1.4'], 'a.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText(rep.fileLabel, { exact: false }), {
      target: { files: [file] },
    });
    const save = screen.getByRole('button', { name: rep.saveReplace }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(rep.reasonLabel, { exact: false }), {
      target: { value: 'Radiologist corrected the file' },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(up.replaceReport).toHaveBeenCalledWith('s1', file, 'Radiologist corrected the file'),
    );
    expect(await screen.findByText(new RegExp(rep.delivery.NOT_SENT_NO_PHONE!))).toBeTruthy();
  });

  it('a person with no report rights sees the state of the report but no action', () => {
    render(<ReportPanel study={reported()} rights={NONE} onChanged={() => undefined} />);
    expect(screen.getByText(/Current report: version 1 · PDF/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('Send to patient shows the last sent status, and it changes after a send', async () => {
    api.loadStudy.mockResolvedValue({
      ok: true,
      data: {
        ...detail(reported()),
        delivery: { sent: false, at: null, reason: 'NO_SENDER' },
      },
    });
    api.shareReport.mockResolvedValue({
      ok: true,
      data: {
        id: 'x',
        reportId: 'r1',
        channel: 'WHATSAPP',
        status: 'SENT',
        sentAt: '2026-12-16T08:00:00.000Z',
      },
    });
    render(<ReportPanel study={reported()} rights={TECH} onChanged={() => undefined} />);
    expect(await screen.findByText(rep.lastSent.NO_SENDER!)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Tell Meena Rao on WhatsApp/ }));
    await waitFor(() => expect(api.shareReport).toHaveBeenCalledWith('r1'));
    expect(await screen.findByText(/Last sent to the patient:/)).toBeTruthy();
    expect(screen.queryByText(rep.lastSent.NO_SENDER!)).toBeNull();
  });
});

describe('Open on a done scan in the work list', () => {
  const list = (row: StudyRow): StudiesResponse => ({
    items: [row],
    total: 1,
    page: 1,
    pageSize: 25,
  });

  it('shows the report (Open, Print copy, Download) with the contrast and film used below it', async () => {
    const row = reported();
    api.loadStudy.mockResolvedValue({
      ok: true,
      data: {
        ...detail(row),
        usage: [
          {
            consumableId: 'f1',
            name: 'Dry film 14x17 pack',
            kind: 'FILM',
            unit: 'PACK',
            quantity: 2,
          },
        ],
      },
    });
    render(
      <RadiologyWorklist initial={list(row)} initialErrorCode={null} canPerform report={TECH} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Open the scan of Meena Rao/ }));
    expect(await screen.findByText(/Current report: version 1 · PDF/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open the report of Meena Rao/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Download the report of Meena Rao/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Print the report of Meena Rao/ })).toBeTruthy();
    const used = await screen.findByText(/Dry film 14x17 pack: 2 PACK/);
    // the stock used comes after the report in the dialog
    const heading = screen.getByRole('heading', { name: rep.panelHeading });
    expect(heading.compareDocumentPosition(used) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a scan still being worked on shows no report part', async () => {
    api.listConsumables.mockResolvedValue({
      ok: true,
      data: { items: [], total: 0, page: 1, pageSize: 25 },
    });
    render(
      <RadiologyWorklist
        initial={list(study({ status: 'BILLED', doneAt: null }))}
        initialErrorCode={null}
        canPerform
        report={TECH}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Open the scan of Meena Rao/ }));
    await screen.findByText(staffCopy.radiology.work.contrastNotPossible);
    expect(screen.queryByRole('heading', { name: rep.panelHeading })).toBeNull();
  });
});
