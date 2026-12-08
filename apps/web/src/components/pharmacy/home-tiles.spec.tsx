import { render, screen } from '@testing-library/react';
import { orderTabs } from '@/config/pharmacy-tab-groups';
import { PharmacyHomeTiles } from './home-tiles';

const tabs = ['inbox', 'bills', 'stock', 'medicines', 'dues', 'returns', 'shifts'];

describe('Pharmacy home tiles', () => {
  it('shows real numbers for what the summary holds and links only to tabs the person has', () => {
    render(
      <PharmacyHomeTiles
        tabs={tabs}
        summary={{
          today: '2026-12-08',
          sales: { bills: 12, totalPaise: 1234500, returnedPaise: 10000 },
          dues: { customers: 3, duePaise: 25000 },
          stock: { lowStock: 4, nearExpiry: 7, soonDays: 90 },
          missingGst: 2,
          myShift: { id: 's1', openedAt: '2026-12-08T04:00:00Z' },
          openShifts: 1,
        }}
      />,
    );
    expect(screen.getByTestId('pb-tile-sales').textContent).toContain('₹12,345.00');
    expect(screen.getByTestId('pb-tile-sales').textContent).toContain('12 bills');
    expect(screen.getByTestId('pb-tile-sales').getAttribute('href')).toBe(
      '/app/pharmacy?tab=bills',
    );
    expect(screen.getByTestId('pb-tile-dues').textContent).toContain('3 customers');
    expect(screen.getByTestId('pb-tile-near').textContent).toContain('within 90 days');
    expect(screen.getByTestId('pb-tile-gst').textContent).toContain('2');
    expect(screen.getByTestId('pb-tile-shift').textContent).toContain('Open');
    expect(screen.getByTestId('pb-tile-open').textContent).toContain('1');
  });

  it('draws no tile for a block the API did not send, and no link to a tab the person does not have', () => {
    render(
      <PharmacyHomeTiles
        tabs={['stock']}
        summary={{
          today: '2026-12-08',
          stock: { lowStock: 0, nearExpiry: 0, soonDays: 90 },
          myShift: null,
        }}
      />,
    );
    expect(screen.queryByTestId('pb-tile-sales')).toBeNull();
    expect(screen.queryByTestId('pb-tile-dues')).toBeNull();
    expect(screen.getByTestId('pb-tile-low').getAttribute('href')).toBe('/app/pharmacy?tab=stock');
    expect(screen.getByTestId('pb-tile-shift').textContent).toContain('Not open');
    expect(screen.getByTestId('pb-tile-shift').getAttribute('href')).toBeNull();
  });

  it('renders nothing at all when the summary is empty', () => {
    const { container } = render(
      <PharmacyHomeTiles tabs={tabs} summary={{ today: '2026-12-08' }} />,
    );
    expect(container.innerHTML).toBe('');
  });
});

describe('the grouped tab order', () => {
  it('puts the tabs in screen order with their group, and unknown tabs last', () => {
    const out = orderTabs([
      { value: 'reports' },
      { value: 'medicines' },
      { value: 'zzz' },
      { value: 'inbox' },
      { value: 'stock' },
    ]);
    expect(out.map((t) => [t.value, t.group])).toEqual([
      ['inbox', 'sell'],
      ['stock', 'stock'],
      ['medicines', 'lists'],
      ['reports', 'money'],
      ['zzz', undefined],
    ]);
  });
});
