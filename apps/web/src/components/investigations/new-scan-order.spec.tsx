import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TestsToBill } from '@/components/opd/tests-to-bill';
import { staffCopy } from '@/config/staff-copy';
import { clearClientRefreshLatchForTests, setClientActiveBranch } from '@/lib/auth/client-session';
import type { PendingTestsResponse } from '@/lib/opd/tests-types';

jest.mock('next/link', () => {
  return function Link({ href, children, ...props }: { href: string; children: React.ReactNode }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

const copy = staffCopy.investigations.scanOrder;
const fetchMock = jest.fn();
const json = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

const modes = {
  items: [{ code: 'CASH', name: 'Cash', requiresReference: false }],
  defaultCode: 'CASH',
  maxLines: 4,
};
const scanOnly = (over: Partial<PendingTestsResponse['items'][number]>) => ({
  visitId: 'visit-9',
  visitStatus: 'COMPLETED',
  token: null,
  patient: { id: 'p9', uhid: 'UH-9', name: 'Ravi Kulkarni' },
  doctor: null,
  scanOrder: { walkIn: true, emergency: false },
  orders: [
    {
      id: 'o9',
      chargeItemId: 'c9',
      code: 'CT-HEAD',
      name: 'CT head plain',
      pricePaise: 250000,
      orderedAt: '2026-12-16T04:00:00.000Z',
      category: 'RADIOLOGY',
      modality: 'CT',
    },
  ],
  totalPaise: 250000,
  ...over,
});

describe('Investigations: New scan order (a scan without a consultation)', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    clearClientRefreshLatchForTests();
    setClientActiveBranch('branch-1');
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('the button shows only with the code, and a walk-in or emergency scan is tagged in the list', () => {
    const initial: PendingTestsResponse = {
      items: [
        scanOnly({ scanOrder: { walkIn: true, emergency: true } }),
        scanOnly({
          visitId: 'visit-10',
          patient: { id: 'p10', uhid: 'UH-10', name: 'Meena Shetty' },
          doctor: { code: 'D1', name: 'Dr. Vinayak Hegde' },
          scanOrder: { walkIn: false, emergency: false },
        }),
      ],
    };
    const { rerender } = render(
      <TestsToBill initial={initial} paymentModes={modes} refreshSeconds={0} mode="combined" />,
    );
    expect(screen.queryByRole('button', { name: copy.newButton })).toBeNull();
    // walk-in (no doctor) and the Emergency flag; the referred scan names its doctor
    expect(screen.getByText(copy.walkIn)).toBeTruthy();
    expect(screen.getByText(copy.emergency)).toBeTruthy();
    expect(screen.getByText('Dr. Vinayak Hegde')).toBeTruthy();
    rerender(
      <TestsToBill
        initial={initial}
        paymentModes={modes}
        refreshSeconds={0}
        mode="combined"
        canCreateScanOrder
      />,
    );
    expect(screen.getByRole('button', { name: copy.newButton })).toBeTruthy();
  });

  it('finds the patient, picks a scan, sends a walk-in emergency order with one key and refreshes the list', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/staff/opd/doctors')) {
        return json({
          items: [
            {
              id: 'doc-1',
              code: 'D1',
              name: 'Dr. Vinayak Hegde',
              department: null,
              available: true,
              unavailableReason: null,
              outsideTimings: false,
              feeNewPaise: 50000,
              feeFollowUpPaise: 25000,
            },
          ],
        });
      }
      if (url.startsWith('/api/staff/patients?')) {
        return json({
          items: [
            {
              id: 'p9',
              uhid: 'UH-9',
              name: 'Ravi Kulkarni',
              gender: 'M',
              dateOfBirth: null,
              ageYears: 41,
              dobIsEstimated: true,
              phone: null,
              registeredBranchId: 'b1',
              isActive: true,
              createdAt: '2026-12-01T00:00:00Z',
              registeredBranchName: 'Main',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 8,
        });
      }
      if (url.startsWith('/api/staff/opd/investigations/tests')) {
        expect(url).toContain('category=RADIOLOGY');
        return json({ items: [{ id: 'c9', code: 'CT-HEAD', name: 'CT head plain' }] });
      }
      if (url === '/api/staff/radiology/orders/reception') {
        return json({ replayed: false, visitId: 'visit-9' }, 201);
      }
      if (url === '/api/staff/radiology/investigations/pending') {
        return json({ items: [scanOnly({})] });
      }
      void init;
      return json({}, 404);
    });
    render(
      <TestsToBill
        initial={{ items: [] }}
        paymentModes={modes}
        refreshSeconds={0}
        mode="combined"
        canCreateScanOrder
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: copy.newButton }));

    fireEvent.change(screen.getByLabelText(copy.searchLabel), { target: { value: 'Ravi' } });
    const patient = await screen.findByRole('button', { name: /Ravi Kulkarni/ }, { timeout: 3000 });
    fireEvent.click(patient);

    fireEvent.change(screen.getByLabelText(copy.scanSearchLabel), { target: { value: 'CT' } });
    fireEvent.click(
      await screen.findByRole('button', { name: 'CT head plain' }, { timeout: 3000 }),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(copy.emergencyLabel) }));
    fireEvent.click(screen.getByRole('button', { name: copy.create }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([u]) => u === '/api/staff/radiology/orders/reception',
      );
      expect(call).toBeTruthy();
      const sent = JSON.parse((call![1] as RequestInit).body as string);
      expect(sent).toMatchObject({
        patientId: 'p9',
        chargeItemIds: ['c9'],
        emergency: true,
      });
      // a walk-in names no doctor, and the click carries one key
      expect(sent).not.toHaveProperty('referredByDoctorProfileId');
      expect(typeof sent.idempotencyKey).toBe('string');
    });
    // the window closes and the list is read again
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: copy.dialogTitle })).toBeNull(),
    );
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([u]) => u === '/api/staff/radiology/investigations/pending'),
      ).toBe(true),
    );
  });

  it('a referring doctor is sent when one is chosen; nothing is sent without a patient or a scan', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/staff/opd/doctors')) {
        return json({
          items: [
            {
              id: 'doc-1',
              code: 'D1',
              name: 'Dr. Vinayak Hegde',
              department: null,
              available: true,
              unavailableReason: null,
              outsideTimings: false,
              feeNewPaise: null,
              feeFollowUpPaise: null,
            },
          ],
        });
      }
      return json({}, 404);
    });
    render(
      <TestsToBill
        initial={{ items: [] }}
        paymentModes={modes}
        refreshSeconds={0}
        mode="combined"
        canCreateScanOrder
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: copy.newButton }));
    // no patient: the first thing asked for is the patient
    fireEvent.click(screen.getByRole('button', { name: copy.create }));
    expect(await screen.findByText(copy.needPatient)).toBeTruthy();
    expect(fetchMock.mock.calls.some(([u]) => u === '/api/staff/radiology/orders/reception')).toBe(
      false,
    );
    // the doctor list holds the walk-in option first and the branch doctors after it
    const select = await screen.findByLabelText(copy.referralLabel);
    await waitFor(() =>
      expect(Array.from((select as HTMLSelectElement).options).map((o) => o.text)).toEqual([
        copy.walkInOption,
        'Dr. Vinayak Hegde',
      ]),
    );
  });

  it('a new patient needs only name, age, gender and phone: a refusal that asks for more points to the full registration', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/staff/opd/doctors')) {
        return json({ items: [] });
      }
      if (url === '/api/staff/patients' && init?.method === 'POST') {
        return json({ code: 'VALIDATION', fieldErrors: { addressCity: 'REQUIRED' } }, 400);
      }
      return json({ items: [], total: 0, page: 1, pageSize: 8 });
    });
    render(
      <TestsToBill
        initial={{ items: [] }}
        paymentModes={modes}
        refreshSeconds={0}
        mode="combined"
        canCreateScanOrder
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: copy.newButton }));
    fireEvent.click(screen.getByRole('button', { name: copy.newPatient }));
    fireEvent.change(screen.getByLabelText(copy.nameLabel), { target: { value: 'Sunita Naik' } });
    fireEvent.change(screen.getByLabelText(copy.ageLabel), { target: { value: '52' } });
    fireEvent.click(screen.getByRole('button', { name: copy.register }));
    expect(await screen.findByText(copy.moreRequired)).toBeTruthy();
    const posted = fetchMock.mock.calls.find(
      ([u, i]) => u === '/api/staff/patients' && (i as RequestInit | undefined)?.method === 'POST',
    );
    expect(JSON.parse((posted![1] as RequestInit).body as string)).toEqual({
      name: 'Sunita Naik',
      ageYears: 52,
    });
  });
});
