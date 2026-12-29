import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { RadiologyReports } from '@/components/radiology/radiology-reports';
import { RadiologyWorklist } from '@/components/radiology/radiology-worklist';
import { staffCopy } from '@/config/staff-copy';
import * as client from '@/lib/radiology/client';
import * as uploads from '@/lib/radiology/upload-client';
import type { StudiesResponse, StudyRow } from '@/lib/radiology/types';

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
jest.mock('@/lib/radiology/upload-client');

const api = jest.mocked(client);
const up = jest.mocked(uploads);
const work = staffCopy.radiology.work;
const rep = staffCopy.radiology.reports;

const study = (over: Partial<StudyRow> = {}): StudyRow => ({
  id: 's1',
  code: 'XR-CHEST',
  name: 'X-ray chest PA view',
  modality: 'XRAY',
  status: 'BILLED',
  contrastPossible: false,
  contrastUsed: null,
  emergency: false,
  createdAt: '2026-12-16T05:00:00.000Z',
  startedAt: null,
  doneAt: null,
  reportedAt: null,
  patient: { id: 'p1', uhid: 'UH001', name: 'Meena Rao', gender: 'F' },
  doctorName: 'Dr Vinayak Hegde',
  technicianName: null,
  consentRecorded: false,
  report: null,
  ...over,
});
const list = (...items: StudyRow[]): StudiesResponse => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 25,
});

beforeEach(() => {
  jest.resetAllMocks();
  api.listConsumables.mockResolvedValue({
    ok: true,
    data: {
      items: [
        {
          id: 'c1',
          code: 'CON',
          name: 'Iohexol 350 bottle',
          kind: 'CONTRAST',
          unit: 'BOTTLE',
          onHand: 5,
          lowStockLevel: 2,
          low: false,
          active: true,
        },
        {
          id: 'f1',
          code: 'FIL',
          name: 'Dry film 14x17 pack',
          kind: 'FILM',
          unit: 'PACK',
          onHand: 9,
          lowStockLevel: 2,
          low: false,
          active: true,
        },
      ],
      total: 2,
      page: 1,
      pageSize: 25,
    },
  });
});

describe('Scan work list', () => {
  it('a technician opens a scan without contrast and marks it done; nothing else is asked', async () => {
    api.completeStudy.mockResolvedValue({
      ok: true,
      data: { study: study({ status: 'DONE' }), lowStock: [] },
    });
    api.listStudies.mockResolvedValue({ ok: true, data: list() });
    render(<RadiologyWorklist initial={list(study())} initialErrorCode={null} canPerform />);
    fireEvent.click(screen.getByRole('button', { name: /Open the scan of Meena Rao/ }));
    expect(await screen.findByText(work.contrastNotPossible)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: work.complete }));
    await waitFor(() =>
      expect(api.completeStudy).toHaveBeenCalledWith('s1', { contrastUsed: false, usage: [] }),
    );
  });

  it('an emergency scan carries the Emergency tag, and a walk-in scan names no doctor in its window', async () => {
    api.listStudies.mockResolvedValue({ ok: true, data: list() });
    render(
      <RadiologyWorklist
        initial={list(study({ emergency: true, doctorName: null }))}
        initialErrorCode={null}
        canPerform
      />,
    );
    expect(screen.getByText(staffCopy.investigations.scanOrder.emergency)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Open the scan of Meena Rao/ }));
    expect(
      await screen.findByText(new RegExp(staffCopy.investigations.scanOrder.walkIn)),
    ).toBeTruthy();
  });

  it('a contrast scan cannot start or finish with contrast until the consent is recorded', async () => {
    api.recordConsent.mockResolvedValue({
      ok: true,
      data: { studyId: 's2', consentRecorded: true, replayed: false },
    });
    api.startStudy.mockResolvedValue({
      ok: true,
      data: {
        ...study({
          id: 's2',
          status: 'IN_PROGRESS',
          contrastUsed: true,
          consentRecorded: true,
          contrastPossible: true,
        }),
        usage: [],
      },
    });
    render(
      <RadiologyWorklist
        initial={list(study({ id: 's2', contrastPossible: true, name: 'CT abdomen' }))}
        initialErrorCode={null}
        canPerform
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Open the scan of Meena Rao/ }));
    fireEvent.click(await screen.findByRole('button', { name: work.contrastYes }));
    expect(screen.getByText(work.consentMissing)).toBeTruthy();
    expect((screen.getByRole('button', { name: work.start }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByRole('button', { name: work.complete }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: work.consentRecord }));
    await waitFor(() => expect(api.recordConsent).toHaveBeenCalledWith('s2', ''));
    expect(await screen.findByText(work.consentRecorded)).toBeTruthy();
    const start = screen.getByRole('button', { name: work.start }) as HTMLButtonElement;
    expect(start.disabled).toBe(false);
    fireEvent.click(start);
    await waitFor(() => expect(api.startStudy).toHaveBeenCalledWith('s2', true));
  });

  it('sends the contrast and film used with the finish, and shows a stock refusal in plain words', async () => {
    api.completeStudy.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'RADIOLOGY_CONFLICT',
      reason: 'NOT_ENOUGH_STOCK',
    });
    render(<RadiologyWorklist initial={list(study())} initialErrorCode={null} canPerform />);
    fireEvent.click(screen.getByRole('button', { name: /Open the scan of Meena Rao/ }));
    await screen.findByText(work.contrastNotPossible);
    await waitFor(() => expect(api.listConsumables).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: work.usageAdd }));
    fireEvent.change(screen.getByLabelText(work.usageItemLabel), { target: { value: 'f1' } });
    fireEvent.change(screen.getByLabelText(work.usageQuantityLabel), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: work.complete }));
    await waitFor(() =>
      expect(api.completeStudy).toHaveBeenCalledWith('s1', {
        contrastUsed: false,
        usage: [{ consumableId: 'f1', quantity: 3 }],
      }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain(
      staffCopy.radiology.errors.conflicts.NOT_ENOUGH_STOCK,
    );
  });

  it('the scan window has three labelled groups with a hint each, one aligned row per item used, and Close in the foot', async () => {
    render(<RadiologyWorklist initial={list(study())} initialErrorCode={null} canPerform />);
    fireEvent.click(screen.getByRole('button', { name: /Open the scan of Meena Rao/ }));
    await screen.findByText(work.contrastNotPossible);
    for (const [heading, hint] of [
      [work.consentGroup, work.consentGroupHint],
      [work.usageGroup, work.usageGroupHint],
    ] as const) {
      const legend = screen.getByText(heading);
      expect(legend.closest('fieldset')?.textContent).toContain(hint);
    }
    const status = screen.getByText(work.statusGroup).closest('fieldset')!;
    // Start the scan and Scan done each carry their one-line hint
    expect(status.textContent).toContain(work.startHint);
    expect(status.textContent).toContain(work.completeHint);
    // approved design: the window's actions stand in its foot, the hints stay in the group
    expect(status.querySelectorAll('button')).toHaveLength(0);
    for (const name of [work.start, work.complete]) {
      expect(screen.getByRole('button', { name }).closest('.form-actions-footer')).toBeTruthy();
    }
    // the row of an item: Item, Quantity and Remove together; Add item sits below the row
    const add = await screen.findByRole('button', { name: work.usageAdd });
    fireEvent.click(add);
    const row = document.querySelector('.usage-row')!;
    expect(row.querySelectorAll('select')).toHaveLength(1);
    expect(row.querySelectorAll('input')).toHaveLength(1);
    expect(row.querySelectorAll('button')).toHaveLength(1);
    expect(row.textContent).toContain(work.usageRemove);
    expect(row.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // the X of the window and Close in its foot
    expect(screen.getAllByRole('button', { name: work.close })).toHaveLength(2);
  });

  it('a finished scan window has the X and a Close in its foot too', async () => {
    api.loadStudy.mockResolvedValue({
      ok: true,
      data: { ...study({ status: 'DONE' }), usage: [], delivery: null },
    });
    render(
      <RadiologyWorklist
        initial={list(study({ status: 'DONE', doneAt: '2026-12-16T06:00:00.000Z' }))}
        initialErrorCode={null}
        canPerform={false}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Open the scan of Meena Rao/ }));
    await screen.findByText(rep.panelHeading);
    expect(screen.getAllByRole('button', { name: work.close })).toHaveLength(2);
  });

  it('a person without the technician code can look but has no start or finish', async () => {
    api.loadStudy.mockResolvedValue({
      ok: true,
      data: { ...study({ status: 'DONE' }), usage: [] },
    });
    render(
      <RadiologyWorklist
        initial={list(study({ status: 'DONE', doneAt: '2026-12-16T06:00:00.000Z' }))}
        initialErrorCode={null}
        canPerform={false}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Open the scan of Meena Rao/ }));
    expect((await screen.findAllByRole('button', { name: work.close })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: work.complete })).toBeNull();
    expect(screen.queryByRole('button', { name: work.start })).toBeNull();
  });
});

describe('Scan reports', () => {
  const done = study({ status: 'DONE', doneAt: '2026-12-16T06:00:00.000Z' });
  const reported = study({
    id: 's3',
    status: 'REPORTED',
    doneAt: '2026-12-16T06:00:00.000Z',
    report: { id: 'r9', version: 2, format: 'PDF' },
  });

  it('the radiologist uploads a file: the button stays off until a file is chosen, and the file goes to the upload call', async () => {
    up.uploadReport.mockResolvedValue({
      ok: true,
      data: { report: {} as never, studyStatus: 'REPORTED' },
    });
    api.listStudies.mockResolvedValue({ ok: true, data: list() });
    render(
      <RadiologyReports
        initial={list(done)}
        initialErrorCode={null}
        canUpload
        canVersion
        canType
        canRead
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Upload the report of Meena Rao/ }));
    const submit = (await screen.findByRole('button', { name: rep.save })) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const file = new File(['%PDF-1.4'], 'chest.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText(rep.fileLabel, { exact: false }), {
      target: { files: [file] },
    });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() => expect(up.uploadReport).toHaveBeenCalledWith('s1', file));
  });

  it('a refused file shows the plain sentence for it (an old Word file)', async () => {
    up.uploadReport.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'RADIOLOGY_INVALID',
      field: 'file',
      reason: 'OLD_WORD_NOT_ACCEPTED',
    });
    render(
      <RadiologyReports
        initial={list(done)}
        initialErrorCode={null}
        canUpload
        canVersion
        canType
        canRead
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Upload the report of Meena Rao/ }));
    const file = new File(['x'], 'chest.doc', { type: 'application/msword' });
    fireEvent.change(await screen.findByLabelText(rep.fileLabel, { exact: false }), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByRole('button', { name: rep.save }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      staffCopy.radiology.errors.reasons.OLD_WORD_NOT_ACCEPTED,
    );
  });

  it('replacing needs a written reason; only a holder of the version code sees the button', async () => {
    up.replaceReport.mockResolvedValue({
      ok: true,
      data: { report: {} as never, studyStatus: 'REPORTED' },
    });
    api.listStudies.mockResolvedValue({ ok: true, data: list() });
    const { unmount } = render(
      <RadiologyReports
        initial={list(reported)}
        initialErrorCode={null}
        canUpload
        canVersion
        canType
        canRead
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Upload a new version of the report of Meena Rao/ }),
    );
    const submit = (await screen.findByRole('button', {
      name: rep.saveReplace,
    })) as HTMLButtonElement;
    const file = new File(['%PDF-1.4'], 'v2.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText(rep.fileLabel, { exact: false }), {
      target: { files: [file] },
    });
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(rep.reasonLabel, { exact: false }), {
      target: { value: 'Left and right were swapped' },
    });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() =>
      expect(up.replaceReport).toHaveBeenCalledWith('s3', file, 'Left and right were swapped'),
    );
    unmount();
    render(
      <RadiologyReports
        initial={list(reported)}
        initialErrorCode={null}
        canUpload
        canVersion={false}
        canType={false}
        canRead
      />,
    );
    expect(
      screen.queryByRole('button', { name: /Upload a new version of the report of/ }),
    ).toBeNull();
  });

  it('opens a report through our own route (no token in the address); hidden without the read code', () => {
    const { unmount } = render(
      <RadiologyReports
        initial={list(reported)}
        initialErrorCode={null}
        canUpload
        canVersion
        canType
        canRead
      />,
    );
    const link = screen.getByRole('link', { name: rep.open });
    expect(link.getAttribute('href')).toBe('/api/staff/radiology/reports/r9/file');
    expect(link.getAttribute('href')).not.toMatch(/token|bearer|eyJ/i);
    expect(link.getAttribute('rel')).toContain('noopener');
    unmount();
    render(
      <RadiologyReports
        initial={list(reported)}
        initialErrorCode={null}
        canUpload={false}
        canVersion={false}
        canType={false}
        canRead={false}
      />,
    );
    expect(screen.queryByRole('link', { name: rep.open })).toBeNull();
    expect(screen.queryByRole('button', { name: /Upload the report/ })).toBeNull();
  });

  it('lists every version with its reason, newest first, and links each one', async () => {
    api.listReportVersions.mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: 'r9',
            version: 2,
            format: 'PDF',
            contentType: 'application/pdf',
            sizeBytes: 20480,
            originalFilename: 'v2.pdf',
            isCurrent: true,
            reason: 'Left and right were swapped',
            uploadedBy: { id: 'u1', name: 'Dr Meenakshi Iyer' },
            createdAt: '2026-12-16T07:00:00.000Z',
          },
          {
            id: 'r8',
            version: 1,
            format: 'DOCX',
            contentType: 'x',
            sizeBytes: 10240,
            originalFilename: 'v1.docx',
            isCurrent: false,
            reason: null,
            uploadedBy: { id: 'u1', name: 'Dr Meenakshi Iyer' },
            createdAt: '2026-12-16T06:30:00.000Z',
          },
        ],
      },
    });
    render(
      <RadiologyReports
        initial={list(reported)}
        initialErrorCode={null}
        canUpload
        canVersion
        canType
        canRead
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Versions of the report of Meena Rao/ }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/Left and right were swapped/)).toBeTruthy();
    expect(within(dialog).getByText(rep.current)).toBeTruthy();
    expect(within(dialog).getByText(rep.older)).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: rep.download }).getAttribute('href')).toBe(
      '/api/staff/radiology/reports/r8/file',
    );
  });
});

describe('Scan reports: who sees which report buttons', () => {
  const doneRow = study({ id: 'd1', status: 'DONE', doneAt: '2026-12-16T05:20:00.000Z' });
  const typedRow = study({
    id: 'd2',
    status: 'REPORTED',
    doneAt: '2026-12-16T05:20:00.000Z',
    report: { id: 'rt', version: 2, format: 'TYPED' },
  });
  const fileRow = study({
    id: 'd3',
    status: 'REPORTED',
    doneAt: '2026-12-16T05:20:00.000Z',
    report: { id: 'rf', version: 1, format: 'PDF' },
  });

  it('the radiologist can type a report that is not there yet, and edit or retype a reported one', () => {
    render(
      <RadiologyReports
        initial={list(doneRow, typedRow, fileRow)}
        initialErrorCode={null}
        canUpload
        canVersion
        canType
        canRead
        canShare
      />,
    );
    expect(screen.getByRole('button', { name: /Type the report of Meena Rao/ })).toBeTruthy();
    // a typed report is edited; a file report can be typed as a new version
    expect(screen.getByText(rep.editTyped)).toBeTruthy();
    expect(screen.getByText(rep.typeNewVersion)).toBeTruthy();
    expect(screen.getAllByText(/Version 2 · Typed/).length).toBeGreaterThan(0);
  });

  it('the technician uploads files and new versions but never gets a Type or Edit button', () => {
    render(
      <RadiologyReports
        initial={list(doneRow, typedRow, fileRow)}
        initialErrorCode={null}
        canUpload
        canVersion
        canType={false}
        canRead
        canShare
      />,
    );
    expect(screen.getByRole('button', { name: /Upload the report of Meena Rao/ })).toBeTruthy();
    expect(
      screen.getAllByRole('button', { name: /Upload a new version of the report/ }).length,
    ).toBe(2);
    expect(screen.queryByText(rep.type)).toBeNull();
    expect(screen.queryByText(rep.editTyped)).toBeNull();
    expect(screen.queryByText(rep.typeNewVersion)).toBeNull();
  });
});
