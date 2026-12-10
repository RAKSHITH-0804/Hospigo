import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { VisitPaid } from '@/components/opd/visit-paid';
import { staffCopy } from '@/config/staff-copy';
import type { VisitView } from '@/lib/opd/types';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
jest.mock('@/lib/print/direct-print', () => ({
  printDirect: jest.fn(async () => ({ ok: true })),
  printPaths: jest.requireActual('@/lib/print/direct-print').printPaths,
}));

const copy = staffCopy.opd.afterCash;

const visit = {
  id: 'v1',
  status: 'WAITING',
  visitType: 'NEW',
  visitDate: '2026-12-10',
  branch: { id: 'b1', name: 'Hubballi Main' },
  patient: { id: 'p1', uhid: '2627/00416', name: 'Vasanthi Bhat' },
  doctor: { id: 'd1', code: 'D1', name: 'Dr. Vinayak Hegde' },
  token: { date: '2026-12-10', no: 1, label: 'T1' },
  receptionSymptoms: 'Fever and body ache since yesterday',
  bill: {
    totalPaise: 50_000,
    payments: [
      {
        id: 'pay1',
        receiptNumber: 'OPD/2026-27/00112',
        amountPaise: 50_000,
        paymentMode: { code: 'CASH', name: 'Cash' },
      },
    ],
  },
} as unknown as VisitView;

describe('the New visit page after Take cash', () => {
  it('shows the banner, the locked visit with a large token, fee, paid and receipt number', () => {
    render(<VisitPaid visit={visit} />);
    expect(screen.getByRole('status').textContent).toContain(copy.created);
    expect(screen.getByRole('status').textContent).toContain('Dr. Vinayak Hegde');
    const main = screen.getByTestId('visit-paid');
    for (const text of [
      'Vasanthi Bhat',
      '2627/00416',
      copy.visitTypeNew,
      'Fever and body ache since yesterday',
      'Dr. Vinayak Hegde',
      '₹500.00',
      'Cash ₹500.00',
      'OPD/2026-27/00112',
    ]) {
      expect(main.textContent).toContain(text);
    }
    expect(screen.getByTestId('visit-paid-token').textContent).toBe('T1');
  });

  it('prints exactly the fee receipt and the file label, each with a Print, plus Print all (2); no visit token', () => {
    render(<VisitPaid visit={visit} />);
    expect(screen.getByRole('button', { name: `Print ${copy.feeReceipt}` })).toBeTruthy();
    expect(screen.getByRole('button', { name: `Print ${copy.fileLabel}` })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Print all (2)' })).toBeTruthy();
    expect(screen.queryByText(/visit token/i)).toBeNull();
  });

  it('has the three ways on', () => {
    render(<VisitPaid visit={visit} />);
    const nav = screen.getByTestId('visit-paid');
    expect(within(nav).getByRole('link', { name: copy.toQueue }).getAttribute('href')).toBe(
      '/app/opd',
    );
    expect(within(nav).getByRole('link', { name: copy.newVisit }).getAttribute('href')).toBe(
      '/app/patients',
    );
    expect(
      within(nav).getAllByRole('link', { name: copy.backToPatient })[0]!.getAttribute('href'),
    ).toBe('/app/patients/p1');
  });

  it('a free visit says so, has no receipt row and no symptoms row when none were typed', () => {
    render(
      <VisitPaid
        visit={{ ...visit, receptionSymptoms: null, bill: { ...visit.bill!, payments: [] } }}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain(copy.createdFree);
    expect(screen.getByText(copy.nothingPaid)).toBeTruthy();
    expect(screen.queryByText(copy.receiptNumber)).toBeNull();
    expect(screen.queryByText(copy.symptoms)).toBeNull();
  });
});
