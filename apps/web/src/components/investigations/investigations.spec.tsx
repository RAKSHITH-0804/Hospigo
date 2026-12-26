import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { InvestigationsTabs } from '@/components/investigations/investigations-tabs';
import { ReceiptsList } from '@/components/investigations/receipts-list';
import { TestsToBill } from '@/components/opd/tests-to-bill';
import { hasInvestigations, investigationsAccess } from '@/config/investigations';
import { staffCopy } from '@/config/staff-copy';
import { clearClientRefreshLatchForTests, setClientActiveBranch } from '@/lib/auth/client-session';
import { fill } from '@/lib/opd/clinical-format';
import type { PendingTestsResponse } from '@/lib/opd/tests-types';
import type { ReceiptRow } from '@/lib/radiology/types';

const printMock = jest.fn(async (path: string) => {
  void path;
  return { ok: true };
});
jest.mock('@/lib/print/direct-print', () => ({
  printDirect: (path: string) => printMock(path),
  printPaths: jest.requireActual('@/lib/print/direct-print').printPaths,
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

const fetchMock = jest.fn();
const json = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
const copy = staffCopy.investigations;

describe('Investigations: who may open what', () => {
  const ALL = ['OPD', 'RADIOLOGY'];
  const reception = [
    'opd.investigations.bill',
    'opd.billing.collect',
    'opd.billing.read',
    'radiology.orders.read',
    'radiology.bills.collect',
    'radiology.bills.read',
  ];

  it('the reception bills lab tests and scans together and reads the receipts', () => {
    expect(investigationsAccess(reception, ALL)).toEqual({
      bill: 'combined',
      receipts: true,
      status: false,
    });
  });

  it('a lab-only reception (Radiology off) still bills the tests and reads receipts', () => {
    expect(investigationsAccess(reception, ['OPD'])).toEqual({
      bill: 'combined',
      receipts: true,
      status: false,
    });
  });

  it('a scan-only billing desk bills scans only and reads the scan bills', () => {
    expect(
      investigationsAccess(
        ['radiology.orders.read', 'radiology.bills.collect', 'radiology.bills.read'],
        ALL,
      ),
    ).toEqual({ bill: 'scans', receipts: true, status: false });
  });

  it('the scan status tab needs Radiology on and radiology.status.read, and nothing else', () => {
    const viewer = ['radiology.status.read'];
    expect(investigationsAccess(viewer, ['RADIOLOGY']).status).toBe(true);
    expect(investigationsAccess(viewer, ['OPD']).status).toBe(false);
    expect(investigationsAccess(['radiology.worklist.read'], ['RADIOLOGY']).status).toBe(false);
  });

  it('a nurse, a technician and a doctor get no Investigations entry', () => {
    for (const permissions of [
      ['opd.queue.read', 'opd.vitals.write'],
      ['radiology.worklist.read', 'radiology.scan.perform', 'radiology.report.upload'],
      ['opd.investigations.order', 'radiology.report.read'],
    ]) {
      expect(hasInvestigations(investigationsAccess(permissions, ALL))).toBe(false);
    }
  });

  it('the scan codes do nothing when Radiology is off for the branch', () => {
    expect(
      investigationsAccess(
        ['radiology.orders.read', 'radiology.bills.collect', 'radiology.bills.read'],
        ['OPD'],
      ),
    ).toEqual({ bill: null, receipts: false, status: false });
  });

  it('the tabs show only with two sections, and mark the open one', () => {
    const { container, rerender } = render(
      <InvestigationsTabs
        access={{ bill: 'combined', receipts: true, status: false }}
        active="receipts"
      />,
    );
    expect(
      screen.getByRole('link', { name: copy.tabs.receipts }).getAttribute('aria-current'),
    ).toBe('page');
    expect(screen.getByRole('link', { name: copy.tabs.bill }).getAttribute('href')).toBe(
      '/app/investigations',
    );
    rerender(
      <InvestigationsTabs
        access={{ bill: 'combined', receipts: false, status: false }}
        active="bill"
      />,
    );
    expect(container.querySelector('nav')).toBeNull();
  });
});

describe('Investigations: tests to bill (lab tests and scans together, one receipt)', () => {
  const modes = {
    items: [
      { code: 'CASH', name: 'Cash', requiresReference: false },
      { code: 'UPI', name: 'UPI', requiresReference: true },
    ],
    defaultCode: 'CASH',
    maxLines: 4,
  };
  const pending: PendingTestsResponse = {
    items: [
      {
        visitId: 'visit-1',
        visitStatus: 'IN_CONSULTATION',
        token: 'T3',
        patient: { id: 'p1', uhid: 'UH-1', name: 'Asha Rao' },
        doctor: { code: 'D2', name: 'Dr. Vinayak Hegde' },
        orders: [
          {
            id: 'o1',
            chargeItemId: 'c1',
            code: 'INVA',
            name: 'Blood sugar fasting',
            pricePaise: 30000,
            orderedAt: '2026-12-16T04:00:00.000Z',
            category: 'LAB',
          },
          {
            id: 'o2',
            chargeItemId: 'c2',
            code: 'XR-CHEST',
            name: 'X-ray chest PA view',
            pricePaise: 40000,
            orderedAt: '2026-12-16T04:01:00.000Z',
            category: 'RADIOLOGY',
            modality: 'XRAY',
          },
        ],
        totalPaise: 70000,
      },
    ],
  };
  const billed = {
    replayed: false,
    visitId: 'visit-1',
    bill: {
      id: 'bill-9',
      billNumber: 'B-26/00009',
      billType: 'INVESTIGATION',
      billDate: '2026-12-16',
      subtotalPaise: 70000,
      taxPaise: 0,
      totalPaise: 70000,
      paidPaise: 70000,
      refundedPaise: 0,
      paymentStatus: 'PAID',
      receipts: [
        { receiptNumber: 'R-26/00009', totalPaise: 70000, issuedAt: '2026-12-16T05:00:00Z' },
      ],
    },
    orders: [],
    scans: [{ id: 's1', code: 'XR-CHEST', name: 'X-ray chest PA view' }],
  };

  beforeEach(() => {
    fetchMock.mockReset();
    printMock.mockClear();
    clearClientRefreshLatchForTests();
    setClientActiveBranch('branch-1');
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('offers a scan neither to bill nor as not taken without the scan collecting right', async () => {
    fetchMock.mockReturnValue(new Promise(() => undefined));
    render(
      <TestsToBill
        initial={pending}
        paymentModes={modes}
        refreshSeconds={0}
        mode="combined"
        scansLocked
      />,
    );
    const panel = staffCopy.opd.tests.reception;
    fireEvent.click(
      screen.getByRole('button', { name: fill(panel.openLabel, { name: 'Asha Rao' }) }),
    );
    const take = (name: string) =>
      screen.getByRole('checkbox', { name: fill(panel.takeLabel, { name }) }) as HTMLInputElement;
    expect([take('X-ray chest PA view').disabled, take('X-ray chest PA view').checked]).toEqual([
      true,
      false,
    ]);
    expect(screen.getByText(copy.scanNeedsRight)).toBeTruthy();
    // declining the lab test sends the lab test alone
    fireEvent.click(take('Blood sugar fasting'));
    fireEvent.change(
      screen.getByLabelText(fill(panel.reasonLabel, { name: 'Blood sugar fasting' })),
      { target: { value: 'Done elsewhere' } },
    );
    expect(
      screen.queryByLabelText(fill(panel.reasonLabel, { name: 'X-ray chest PA view' })),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: panel.markNotTaken }));
    const body = JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body)) as object;
    expect(body).toEqual({ notTaken: [{ orderId: 'o1', reason: 'Done elsewhere' }] });
  });

  it('lists the lab test and the scan of one patient, the scan tagged', () => {
    render(
      <TestsToBill initial={pending} paymentModes={modes} refreshSeconds={0} mode="combined" />,
    );
    expect(screen.getByText('Blood sugar fasting')).toBeTruthy();
    expect(screen.getByText('X-ray chest PA view')).toBeTruthy();
    expect(screen.getAllByText(copy.scanTag)).toHaveLength(1);
  });

  it('one call bills both, and the same panel then says Paid with the receipt to print (no new page)', async () => {
    fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${path}`;
      if (key === 'POST /api/staff/radiology/investigations/visit-1/bills') {
        return json(billed, 201);
      }
      if (key === 'GET /api/staff/radiology/investigations/pending') {
        return json({ items: [] });
      }
      throw new Error(`unexpected fetch ${key}`);
    });
    render(
      <TestsToBill initial={pending} paymentModes={modes} refreshSeconds={0} mode="combined" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Bill tests for Asha Rao' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Take cash ₹700.00' }));
    });
    const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/visit-1/bills'))!;
    expect(JSON.parse(String((call[1] as RequestInit).body))).toMatchObject({
      orderIds: ['o1', 'o2'],
      expectedTotalPaise: 70000,
    });
    // the billed patient left the list, but the panel stays with the receipt
    expect(screen.getByText(copy.paid.title)).toBeTruthy();
    expect(screen.getByText(/bill B-26\/00009 · receipt R-26\/00009/)).toBeTruthy();
    expect(screen.getByText(copy.paid.scanNote)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: copy.paid.printReceipt }));
    await act(async () => {});
    expect(printMock).toHaveBeenCalledWith('/print/investigations/bills/bill-9/receipt');
    // Done closes the panel
    fireEvent.click(screen.getByRole('button', { name: copy.paid.done }));
    expect(screen.queryByText(copy.paid.title)).toBeNull();
  });
});

describe('Investigations: receipts', () => {
  const row = (over: Partial<ReceiptRow> = {}): ReceiptRow => ({
    id: 'b1',
    visitId: 'v1',
    billNumber: '26-27/00012',
    receiptNumbers: ['R-26-27/00008'],
    createdAt: '2026-12-16T05:00:00.000Z',
    totalPaise: 70000,
    paidPaise: 70000,
    refundedPaise: 0,
    patient: { id: 'p1', uhid: 'UH001', name: 'Meena Rao' },
    doctorName: 'Dr. Vinayak Hegde',
    items: ['Blood sugar fasting', 'X-ray chest PA view'],
    scans: [
      {
        id: 's1',
        code: 'XR-CHEST',
        name: 'X-ray chest PA view',
        modality: 'XRAY',
        status: 'BILLED',
      },
    ],
    refundBlocked: false,
    ...over,
  });

  it('lists bills with the receipt number, a print button, and the reason when a scan is done', () => {
    render(
      <ReceiptsList
        initial={{
          items: [
            row(),
            row({ id: 'b2', billNumber: '26-27/00013', refundBlocked: true }),
            row({ id: 'b3', billNumber: '26-27/00014', scans: [], items: ['Lipid profile'] }),
          ],
          total: 3,
          page: 1,
          pageSize: 25,
        }}
        initialErrorCode={null}
        canRefund
      />,
    );
    expect(screen.getByText('26-27/00012')).toBeTruthy();
    expect(screen.getAllByText(/R-26-27\/00008/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: copy.receipts.print })).toHaveLength(3);
    expect(screen.getAllByText(staffCopy.radiology.refundBlocked)).toHaveLength(1);
    // a refund can be asked for the two bills where it is still allowed
    expect(screen.getAllByRole('button', { name: /refund/i }).length).toBeGreaterThanOrEqual(2);
  });

  it('without the refund permission there is no refund button; a failed load says so calmly', () => {
    const { unmount } = render(
      <ReceiptsList
        initial={{ items: [row()], total: 1, page: 1, pageSize: 25 }}
        initialErrorCode={null}
        canRefund={false}
      />,
    );
    expect(screen.queryByRole('button', { name: /refund/i })).toBeNull();
    unmount();
    render(<ReceiptsList initial={null} initialErrorCode="UNAVAILABLE" canRefund={false} />);
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('keeps the section tabs on screen when the list cannot be loaded', () => {
    render(
      <ReceiptsList
        tabs={<nav aria-label="sections" />}
        initial={null}
        initialErrorCode="UNAVAILABLE"
        canRefund={false}
      />,
    );
    expect(screen.getByRole('navigation', { name: 'sections' })).toBeTruthy();
  });
});
