import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HospitalDaysCard } from '@/components/ipd/hospital-days-card';
import { EarlierResults } from '@/components/ipd/earlier-results';
import { PatientFile } from '@/components/ipd/patient-file';
import { staffCopy } from '@/config/staff-copy';
import { isAllowedIpdCall } from '@/lib/ipd/routes';
import type { AdmissionFile, EarlierResultRow, EarlierResultsView } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

const get = jest.fn();
const send = jest.fn();
jest.mock('@/lib/ipd/client', () => ({
  ipdGet: (...a: unknown[]) => get(...a),
  ipdSend: (...a: unknown[]) => send(...a),
}));

const words = staffCopy.ipd.earlier;
const setup = staffCopy.ipd.setup.earlier;

const row = (id: string, extra: Partial<EarlierResultRow> = {}): EarlierResultRow => ({
  id,
  name: `Test ${id}`,
  group: 'LAB',
  orderedAt: '2026-11-20T05:00:00.000Z',
  doctorName: null,
  fromIpNumber: null,
  result: 'PAID_NO_RESULT',
  report: null,
  ...extra,
});

const view = (extra: Partial<EarlierResultsView> = {}): EarlierResultsView => ({
  days: 30,
  cancelled: false,
  more: false,
  items: [],
  ...extra,
});

beforeEach(() => {
  get.mockReset();
  send.mockReset();
});

describe('results from before this admission', () => {
  it('shows each case in words, and opens a report through the admission', async () => {
    const results = Object.keys(words.results);
    get.mockResolvedValue({
      ok: true,
      data: view({
        items: [
          row('ord-scan', {
            group: 'SCAN',
            result: 'REPORT',
            report: { at: '2026-11-21T05:00:00.000Z', replaced: true },
          }),
          ...results.map((result, i) => row(`ord-${i}`, { result, fromIpNumber: '2026/0001' })),
        ],
      }),
    });
    render(<EarlierResults admissionId="adm-1" />);
    await screen.findByText(words.title);
    expect(screen.getByText(fill(words.hint, { days: '30' }))).toBeTruthy();
    for (const result of results) {
      expect(screen.getByText(words.results[result]!)).toBeTruthy();
    }
    expect(screen.getByText(words.replaced)).toBeTruthy();
    expect(screen.getByRole('link', { name: words.openReport }).getAttribute('href')).toBe(
      '/api/staff/ipd/admissions/adm-1/earlier-results/ord-scan/report',
    );
    expect(screen.queryByRole('button', { name: words.more })).toBeNull();
  });

  it('says when there is nothing, and when the admission was cancelled', async () => {
    get.mockResolvedValue({ ok: true, data: view() });
    const first = render(<EarlierResults admissionId="adm-1" />);
    await screen.findByText(words.none);
    first.unmount();
    get.mockResolvedValue({ ok: true, data: view({ cancelled: true }) });
    render(<EarlierResults admissionId="adm-1" />);
    await screen.findByText(words.cancelled);
  });

  it('asks for the next page with Show more', async () => {
    get.mockResolvedValue({ ok: true, data: view({ more: true, items: [row('ord-1')] }) });
    render(<EarlierResults admissionId="adm-1" />);
    fireEvent.click(await screen.findByRole('button', { name: words.more }));
    await waitFor(() =>
      expect(get).toHaveBeenLastCalledWith('admissions/adm-1/earlier-results?page=2'),
    );
  });

  it('is a tab of the patient file only with the right to read sheets', () => {
    const file = {
      id: 'adm-1',
      ipNumber: '2026/0001',
      status: 'ADMITTED',
      admittedAt: '2026-11-22T06:00:00.000Z',
      source: 'OPD',
      reason: 'Fever',
      attender: { name: null, relation: null, phone: null, address: null },
      patient: { id: 'p1', name: 'Suresh Patil', uhid: 'UH1', gender: 'M', ageYears: 58 },
      recordedAdmittedAt: null,
      cancelled: null,
      changes: [],
      bed: null,
      history: [],
    } as unknown as AdmissionFile;
    const page = (canSheets: boolean) => (
      <PatientFile
        admissionId="adm-1"
        initial={file}
        initialErrorCode={null}
        canAllot={false}
        canEdit={false}
        canAdmin={false}
        canSheets={canSheets}
      />
    );
    const tab = () => screen.queryByRole('tab', { name: staffCopy.ipd.file.tabEarlier });
    const without = render(page(false));
    expect(tab()).toBeNull();
    without.unmount();
    render(page(true));
    expect(tab()).not.toBeNull();
    // read only when the tab is opened
    expect(get).not.toHaveBeenCalled();
  });

  it('the web handler passes the list, its page and the setting, and nothing else', () => {
    expect(isAllowedIpdCall('GET', ['admissions', 'adm-12345', 'earlier-results'])).toEqual({
      path: '/ipd/admissions/adm-12345/earlier-results',
      query: ['page'],
    });
    expect(isAllowedIpdCall('PUT', ['settings', 'earlier-results'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['admissions', 'adm-12345', 'earlier-results'])).toBeNull();
  });
});

describe('the days of earlier results in Inpatient set-up', () => {
  const setting = { days: 30, minDays: 1, maxDays: 365, canEdit: true };

  it('saves a whole number inside the limits only', async () => {
    send.mockResolvedValue({ ok: true, data: { days: 90 } });
    const saved = jest.fn();
    render(<HospitalDaysCard kind="earlier" setting={setting} onSaved={saved} />);
    const box = screen.getByLabelText(setup.days);
    for (const bad of ['0', '366', '1.5', '']) {
      fireEvent.change(box, { target: { value: bad } });
      fireEvent.click(screen.getByRole('button', { name: setup.save }));
    }
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: '90' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: setup.save }));
    });
    expect(send).toHaveBeenCalledWith('PUT', 'settings/earlier-results', { days: 90 });
    expect(saved).toHaveBeenCalled();
  });

  it('is read only without the right in every branch', () => {
    render(
      <HospitalDaysCard
        kind="earlier"
        setting={{ ...setting, canEdit: false }}
        onSaved={jest.fn()}
      />,
    );
    expect(screen.getByText(setup.everyBranchOnly)).toBeTruthy();
    expect(screen.queryByLabelText(setup.days)).toBeNull();
  });
});
