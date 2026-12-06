import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import PurchaseOrderPrintPage from '@/app/app/pharmacy/purchase-orders/[id]/print/page';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';

const sessionMock = jest.fn();
const routes = new Map<string, unknown>();

jest.mock('next/navigation', () => ({
  redirect: (target: string) => {
    throw new Error(`REDIRECT:${target}`);
  },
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
jest.mock('@/lib/patients/server', () => ({
  ...jest.requireActual('@/lib/patients/server'),
  fetchStaffOnServer: async (path: string) =>
    routes.has(path) ? routes.get(path) : { status: 'notFound' },
}));
jest.mock('@/lib/auth/guards', () => ({
  requireKind: async () => sessionMock(),
}));
jest.mock('@/components/patients/print-button', () => ({
  PrintButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

const copy = staffCopy.pharmacy.orders.printPage;
const params = { params: Promise.resolve({ id: 'o1' }) };
const session = (permissions: string[]) => ({
  id: 'u1',
  kind: 'HOSPITAL',
  hospitalName: 'Nandavana Hospital',
  permissions,
});
const order = {
  id: 'o1',
  number: 'PO/2026-27/00007',
  status: 'SENT',
  supplier: { id: 's1', code: 'SUP1', name: 'Acme Pharma' },
  note: 'Deliver to the back gate',
  expectedDate: '2026-12-20',
  createdAt: '2026-12-05T06:30:00.000Z',
  lines: [
    {
      id: 'l1',
      medicineName: 'Paracetamol',
      medicineCode: 'PCM',
      unit: 'TABLET',
      packUnit: 'STRIP',
      packsPerBox: 5,
      unitsPerPack: 10,
      ordered: { boxes: 0, packs: 3, units: 0 },
      expectedPricePaise: 9000,
    },
    {
      id: 'l2',
      medicineName: 'Cough syrup',
      medicineCode: 'CSY',
      unit: 'ML',
      packUnit: 'BOTTLE',
      packsPerBox: null,
      unitsPerPack: 100,
      ordered: { boxes: 0, packs: 2, units: 0 },
      expectedPricePaise: null,
    },
  ],
};

beforeEach(() => {
  routes.clear();
  sessionMock.mockReset();
});

describe('purchase order print page', () => {
  it('prints the order with the supplier, the lines and the hospital name', async () => {
    sessionMock.mockResolvedValue(session(['pharmacy.stock.receive']));
    routes.set('/pharmacy/purchase-orders/o1', { status: 'ok', data: order });
    render(await PurchaseOrderPrintPage(params));
    expect(screen.getByText('Nandavana Hospital')).toBeTruthy();
    expect(screen.getByText(copy.heading.replace('{number}', 'PO/2026-27/00007'))).toBeTruthy();
    expect(screen.getByText('Acme Pharma')).toBeTruthy();
    expect(screen.getByText('Deliver to the back gate')).toBeTruthy();
    expect(screen.getByText('Paracetamol')).toBeTruthy();
    expect(screen.getByText('Cough syrup')).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.print })).toBeTruthy();
    expect(screen.getByRole('link', { name: copy.back }).getAttribute('href')).toBe(
      '/app/pharmacy?tab=orders',
    );
  });

  it('without the buying permission the person goes home with the usual notice', async () => {
    sessionMock.mockResolvedValue(session(['pharmacy.stock.read']));
    routes.set('/pharmacy/purchase-orders/o1', { status: 'ok', data: order });
    await expect(PurchaseOrderPrintPage(params)).rejects.toThrow(
      `REDIRECT:${sessionConfig.homeHospital}?notice=no-permission`,
    );
  });

  it('says calmly when the order is not found or the API fails', async () => {
    sessionMock.mockResolvedValue(session(['pharmacy.stock.receive']));
    const missing = render(await PurchaseOrderPrintPage(params));
    expect(screen.getByText(copy.notReady)).toBeTruthy();
    missing.unmount();
    routes.set('/pharmacy/purchase-orders/o1', { status: 'error', code: 'UNAVAILABLE' });
    render(await PurchaseOrderPrintPage(params));
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
