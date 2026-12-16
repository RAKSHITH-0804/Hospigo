import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { RadiologyDashboard } from '@/components/radiology/radiology-dashboard';
import { ScansToBill } from '@/components/radiology/scans-to-bill';
import { staffCopy } from '@/config/staff-copy';
import type { PendingScansResponse } from '@/lib/radiology/types';

jest.mock('next/link', () => {
  return function Link({ href, children, ...props }: { href: string; children: ReactNode }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});
jest.mock('@/lib/radiology/client', () => ({ loadPendingScans: jest.fn() }));

const home = staffCopy.radiology.home;

describe('Radiology dashboard', () => {
  it('draws only the blocks the API sent, with real numbers and a link only for a page the person may open', () => {
    render(
      <RadiologyDashboard
        data={{ pendingOrders: { scans: 5, visits: 3 } }}
        permissions={['radiology.orders.read']}
      />,
    );
    expect(screen.getByText(home.pending.title)).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByRole('link', { name: home.pending.open }).getAttribute('href')).toBe(
      '/app/radiology/orders',
    );
    expect(screen.queryByText(home.stock.title)).toBeNull();
    expect(screen.queryByText(home.catalogue.title)).toBeNull();
  });

  it('lists the items running low with their count and unit', () => {
    render(
      <RadiologyDashboard
        data={{
          lowStock: {
            items: [
              {
                id: 'c1',
                code: 'CON-IOH',
                name: 'Iohexol contrast 100 ml',
                kind: 'CONTRAST',
                unit: 'BOTTLE',
                onHand: 4,
                lowStockLevel: 5,
                low: true,
                active: true,
              },
            ],
          },
        }}
        permissions={['radiology.stock.read']}
      />,
    );
    expect(screen.getByText('Iohexol contrast 100 ml')).toBeTruthy();
    expect(screen.getByText('4 BOTTLE left (alert at 5)')).toBeTruthy();
  });

  it('says so when a person gets no block at all, and shows no placeholder numbers', () => {
    render(<RadiologyDashboard data={{}} permissions={[]} />);
    expect(screen.getByText(home.nothing)).toBeTruthy();
    expect(screen.queryByText(home.pending.title)).toBeNull();
  });
});

describe('Scans to bill', () => {
  const list: PendingScansResponse = {
    items: [
      {
        visitId: 'v1',
        visitStatus: 'IN_CONSULTATION',
        token: 'T7',
        patient: { id: 'p1', uhid: 'UH001', name: 'Meena Rao' },
        doctor: { code: 'D1', name: 'Dr. Vinayak Hegde' },
        orders: [
          {
            id: 'o1',
            chargeItemId: 'c1',
            code: 'XR-CHEST',
            name: 'X-ray chest PA view',
            pricePaise: 40000,
            orderedAt: '2026-12-16T05:00:00.000Z',
            modality: 'XRAY',
          },
          {
            id: 'o2',
            chargeItemId: 'c2',
            code: 'USG-ABD',
            name: 'Ultrasound abdomen',
            pricePaise: null,
            orderedAt: '2026-12-16T05:05:00.000Z',
            modality: 'USG',
          },
        ],
        totalPaise: 40000,
      },
    ],
  };

  it('lists the patients with their scans, the kind of each, and flags a scan that has no price', () => {
    render(<ScansToBill initial={list} refreshSeconds={0} paymentModes={null} />);
    expect(screen.getByText('Meena Rao')).toBeTruthy();
    expect(screen.getByText('UH001')).toBeTruthy();
    expect(screen.getByText('X-ray chest PA view')).toBeTruthy();
    expect(screen.getByText(/X-ray$/)).toBeTruthy();
    expect(screen.getByText(new RegExp(staffCopy.radiology.orders.noPrice))).toBeTruthy();
    expect(screen.getByText('T7')).toBeTruthy();
  });

  it('shows an empty state when no scan waits', () => {
    render(<ScansToBill initial={{ items: [] }} refreshSeconds={0} paymentModes={null} />);
    expect(screen.getByText(staffCopy.radiology.orders.empty)).toBeTruthy();
  });
});
