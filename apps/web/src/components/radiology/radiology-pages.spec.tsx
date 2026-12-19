import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { RadiologyDashboard } from '@/components/radiology/radiology-dashboard';
import { staffCopy } from '@/config/staff-copy';

jest.mock('next/link', () => {
  return function Link({ href, children, ...props }: { href: string; children: ReactNode }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

const home = staffCopy.radiology.home;

describe('Radiology dashboard', () => {
  it('draws only the blocks the API sent, with real numbers and a link only for a page the person may open', () => {
    render(
      <RadiologyDashboard
        data={{ pendingOrders: { scans: 5, visits: 3 } }}
        permissions={['radiology.orders.read', 'radiology.bills.collect']}
      />,
    );
    expect(screen.getByText(home.pending.scans)).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    // the billing desk of a big hospital reaches the scans to bill on the Investigations page
    expect(screen.getByRole('link', { name: home.pending.open }).getAttribute('href')).toBe(
      '/app/investigations',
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
    expect(screen.queryByText(home.pending.scans)).toBeNull();
  });

  it('a compact row of tiles tells scans ordered-not-billed apart from paid scans, counts Reported today, and links to Scan status', () => {
    const { container } = render(
      <RadiologyDashboard
        data={{
          pendingOrders: { scans: 5, visits: 3 },
          work: { toScan: 7, inProgress: 2, toReport: 4, reportedToday: 6 },
        }}
        permissions={['radiology.status.read', 'radiology.worklist.read']}
      />,
    );
    const tiles = container.querySelector('[data-testid="radiology-tiles"]')!;
    for (const label of [
      home.pending.scans,
      home.pending.visits,
      home.work.toScan,
      home.work.inProgress,
      home.work.toReport,
      home.work.reportedToday,
    ]) {
      expect(tiles.textContent).toContain(label);
    }
    expect(home.pending.scans).not.toBe(home.work.toScan);
    expect(screen.getByRole('link', { name: home.work.openStatus }).getAttribute('href')).toBe(
      '/app/investigations?tab=status',
    );
    // no Scan status link without the permission
    expect(screen.getByRole('link', { name: home.work.openWorklist })).toBeTruthy();
  });

  it('shows no Scan status link to a person without radiology.status.read', () => {
    render(
      <RadiologyDashboard
        data={{ work: { toScan: 1, inProgress: 0, toReport: 0, reportedToday: 0 } }}
        permissions={['radiology.worklist.read']}
      />,
    );
    expect(screen.queryByRole('link', { name: home.work.openStatus })).toBeNull();
  });
});
