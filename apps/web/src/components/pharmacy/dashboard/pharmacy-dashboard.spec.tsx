import { render, screen, within } from '@testing-library/react';
import { PharmacyDashboard } from '@/components/pharmacy/dashboard/pharmacy-dashboard';
import { staffCopy } from '@/config/staff-copy';
import type { DashboardAnswer } from '@/lib/pharmacy/dashboard-types';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
jest.mock('@/lib/pharmacy/client', () => ({ listMedicines: jest.fn() }));
jest.mock('@/lib/pharmacy/availability-client', () => ({ getAvailability: jest.fn() }));

const copy = staffCopy.pharmacy.dashboard;

const pharmacistData: DashboardAnswer = {
  today: '2026-12-08',
  prescriptions: {
    waiting: 36,
    items: [
      {
        consultationId: 'c1',
        patientName: 'Manjunath Reddy',
        token: 'T1',
        doctorName: 'Dr. Vinayak Hegde',
        medicinesToGive: 2,
        expiresInDays: 1,
      },
      {
        consultationId: 'c2',
        patientName: 'Meera Menon',
        token: 'T14',
        doctorName: 'Suresh Naik',
        medicinesToGive: 1,
        expiresInDays: 0,
      },
    ],
  },
  lowStock: {
    count: 7,
    items: [{ medicineId: 'm1', name: 'Dolo 650', reorderLevel: 200, onHand: 20 }],
  },
  expiring: {
    count: 3,
    soonDays: 90,
    items: [
      {
        medicineName: 'Calcium and Vitamin D3',
        batchNumber: 'A25106',
        expiryDate: '2027-01-31',
        units: 140,
        daysLeft: 54,
      },
    ],
  },
  dues: { customers: 0, duePaise: 0 },
  missingGst: 30,
};

const adminData: DashboardAnswer = {
  ...pharmacistData,
  dues: { customers: 4, duePaise: 365_000 },
  missingGst: 0,
  sales: {
    bills: 42,
    totalPaise: 1_842_000,
    cashPaise: 1_124_000,
    upiPaise: 618_000,
    otherPaise: 0,
    creditPaise: 100_000,
    returnedPaise: 14_000,
    returnCount: 2,
  },
  lastDays: [
    { day: '2026-12-02', netPaise: 1_420_000 },
    { day: '2026-12-03', netPaise: 1_680_000 },
    { day: '2026-12-04', netPaise: 1_510_000 },
    { day: '2026-12-05', netPaise: 1_940_000 },
    { day: '2026-12-06', netPaise: 960_000 },
    { day: '2026-12-07', netPaise: 1_730_000 },
    { day: '2026-12-08', netPaise: 1_828_000 },
  ],
  topSelling: [{ name: 'Dolo 650', unit: 'TABLET', quantityUnits: 310, amountPaise: 124_000 }],
  stockValuePaise: 68_430_000,
  setup: {
    done: 2,
    total: 6,
    steps: [
      { key: 'profile', done: true },
      { key: 'licences', done: true },
      { key: 'suppliers', done: false },
      { key: 'medicines', done: false },
      { key: 'openingStock', done: false },
      { key: 'access', done: false },
    ],
  },
  attention: {
    missingGst: 30,
    lowStockCount: 7,
    lowStockNames: ['Dolo 650', 'Montelukast 10 mg', 'Azithromycin 500 mg'],
    expiringCount: 3,
    expiringNames: ['Calcium and Vitamin D3'],
    soonDays: 90,
  },
};

const view = (data: DashboardAnswer, hour = 19) =>
  render(
    <PharmacyDashboard
      data={data}
      displayName="Lakshmi Prabhu"
      branchName="Hubballi Main"
      hour={hour}
      dateText="Tuesday 8 December 2026"
      canSell
      canBill
      canOpenStaff={false}
    />,
  );

describe('the Pharmacist dashboard', () => {
  it('greets by first name and time of day, with the New sale button and the one-line purpose', () => {
    view(pharmacistData);
    expect(screen.getByRole('heading', { name: 'Good evening, Lakshmi' })).toBeTruthy();
    expect(screen.getByText(/Pharmacy · Hubballi Main\. This is what needs you now/)).toBeTruthy();
    expect(screen.getByTestId('pb-new-sale-link').getAttribute('href')).toBe(
      '/app/pharmacy/counter',
    );
  });

  it('shows the stock search, the daily cards and the lists, and NO money, set-up or chart', () => {
    view(pharmacistData);
    expect(screen.getByRole('heading', { name: copy.search.title })).toBeTruthy();
    expect(within(screen.getByTestId('pd-card-rx')).getByText('36')).toBeTruthy();
    expect(within(screen.getByTestId('pd-card-low')).getByText('7')).toBeTruthy();
    expect(within(screen.getByTestId('pd-card-expiring')).getByText('3')).toBeTruthy();
    expect(screen.queryByTestId('pd-card-sales')).toBeNull();
    expect(screen.queryByTestId('pd-card-stock-value')).toBeNull();
    expect(screen.queryByTestId('pd-setup')).toBeNull();
    expect(screen.queryByTestId('pd-chart')).toBeNull();
    expect(screen.queryByTestId('pd-attention')).toBeNull();
    expect(screen.queryByText(/shift/i)).toBeNull();
  });

  it('shows the real GST count in a banner, and no banner when it is 0', () => {
    const first = view(pharmacistData);
    expect(screen.getByTestId('pd-gst-banner').textContent).toBe(
      '30 medicines have no GST rate and cannot be sold yet. Ask your pharmacy admin to set them.',
    );
    first.unmount();
    view({ ...pharmacistData, missingGst: 0 });
    expect(screen.queryByTestId('pd-gst-banner')).toBeNull();
  });

  it('lists the prescriptions with the doctor title once, "to give", and expiry in red when today', () => {
    view(pharmacistData);
    const rows = within(screen.getByTestId('pd-rx-list')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('Dr. Vinayak Hegde')).toBeTruthy();
    // a stored name without the title gets it, a name with it is left alone (never "Dr Dr.")
    expect(within(rows[1]!).getByText('Dr. Suresh Naik')).toBeTruthy();
    expect(within(rows[0]!).getByText('2 medicines to give')).toBeTruthy();
    expect(within(rows[1]!).getByText('1 medicine to give')).toBeTruthy();
    expect(within(rows[1]!).getByText(staffCopy.pharmacy.rx.expires.today).className).toMatch(
      /destructive/,
    );
    // Open goes straight to the counter for a person who may bill
    expect(
      within(rows[0]!).getByRole('link', { name: copy.waiting.open }).getAttribute('href'),
    ).toBe('/app/pharmacy/counter?rx=c1');
    expect(screen.getByRole('link', { name: 'See all 36' })).toBeTruthy();
  });

  it('keeps the waiting prescriptions a table in the main column of a laptop, stacking only on a phone', () => {
    view(pharmacistData);
    const table = within(screen.getByTestId('pd-rx-list')).getByRole('table');
    // the smallest box width of the table tiers: the six short columns are a table from 36rem
    expect(table.parentElement?.className).toContain('table-stacks-tight');
    expect(table.className).toContain('data-table-stack');
  });

  it('shows low stock and expiring rows with the figures from the API', () => {
    view(pharmacistData);
    const low = within(screen.getByTestId('pd-low-row'));
    expect(low.getByText('Dolo 650')).toBeTruthy();
    expect(low.getByText('Reorder level 200')).toBeTruthy();
    expect(low.getByText('20 left')).toBeTruthy();
    const soon = within(screen.getByTestId('pd-soon-row'));
    expect(soon.getByText('Batch A25106 · 31/01/2027 · 140 units')).toBeTruthy();
    expect(soon.getByText('54 days left')).toBeTruthy();
  });

  it('says so in words when a list is empty, instead of showing nothing', () => {
    view({
      today: '2026-12-08',
      prescriptions: { waiting: 0, items: [] },
      lowStock: { count: 0, items: [] },
      expiring: { count: 0, soonDays: 90, items: [] },
      dues: { customers: 0, duePaise: 0 },
      missingGst: 0,
    });
    expect(screen.getByText(copy.waiting.empty)).toBeTruthy();
    expect(screen.getByText(copy.low.empty)).toBeTruthy();
    expect(screen.getByText(copy.soon.empty)).toBeTruthy();
  });

  it('the greeting follows the hour', () => {
    const morning = view(pharmacistData, 9);
    expect(screen.getByRole('heading', { name: 'Good morning, Lakshmi' })).toBeTruthy();
    morning.unmount();
    view(pharmacistData, 14);
    expect(screen.getByRole('heading', { name: 'Good afternoon, Lakshmi' })).toBeTruthy();
  });
});

describe('the Pharmacy Admin dashboard', () => {
  it('has the admin title and the dated subtitle, and no stock search', () => {
    view(adminData);
    expect(screen.getByRole('heading', { name: copy.adminTitle })).toBeTruthy();
    expect(
      screen.getByText(
        'Hubballi Main · Tuesday 8 December 2026. Sales, money and what needs attention.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('heading', { name: copy.search.title })).toBeNull();
  });

  it('shows the money cards with the API figures (the Sales today card with the bill count)', () => {
    view(adminData);
    const sales = screen.getByTestId('pd-card-sales');
    // the approved design has no dark card: a money card like the others
    expect(sales.className).toContain('kit-stat-money');
    expect(within(sales).getByText('₹18,420.00')).toBeTruthy();
    expect(within(sales).getByText('42 bills')).toBeTruthy();
    expect(within(screen.getByTestId('pd-card-cash')).getByText('₹11,240.00')).toBeTruthy();
    expect(within(screen.getByTestId('pd-card-upi')).getByText('₹6,180.00')).toBeTruthy();
    expect(within(screen.getByTestId('pd-card-credit')).getByText('₹1,000.00')).toBeTruthy();
    expect(within(screen.getByTestId('pd-card-returned')).getByText('₹140.00')).toBeTruthy();
    expect(within(screen.getByTestId('pd-card-returned')).getByText('2 credit notes')).toBeTruthy();
    expect(within(screen.getByTestId('pd-card-owed')).getByText('₹3,650.00')).toBeTruthy();
    expect(
      within(screen.getByTestId('pd-card-stock-value')).getByText('₹6,84,300.00'),
    ).toBeTruthy();
  });

  it('shows the set-up checklist with the real progress, Start links, and hides it when all six are done', () => {
    const first = view(adminData);
    expect(screen.getByTestId('pd-setup-progress-text').textContent).toBe('2 of 6 done');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2');
    expect(screen.getByTestId('pd-step-profile').getAttribute('data-done')).toBe('true');
    const suppliers = within(screen.getByTestId('pd-step-suppliers'));
    expect(suppliers.getByRole('link', { name: copy.setup.start }).getAttribute('href')).toBe(
      '/app/pharmacy?tab=suppliers',
    );
    // a done step has no Start; the staff step has none for a person who may not open the staff list
    expect(within(screen.getByTestId('pd-step-profile')).queryByRole('link')).toBeNull();
    expect(within(screen.getByTestId('pd-step-access')).queryByRole('link')).toBeNull();
    first.unmount();
    view({
      ...adminData,
      setup: {
        done: 6,
        total: 6,
        steps: adminData.setup!.steps.map((s) => ({ ...s, done: true })),
      },
    });
    expect(screen.queryByTestId('pd-setup')).toBeNull();
  });

  it('says how many medicines have negative stock, with a Receive goods action to the negative list', () => {
    view({ ...adminData, negativeStock: { medicines: 2 } });
    const line = screen.getByTestId('pd-negative');
    expect(line.textContent).toContain('2 medicines have negative stock');
    expect(
      within(line).getByRole('link', { name: copy.negative.action }).getAttribute('href'),
    ).toBe('/app/pharmacy?tab=stock&filter=negative');
  });

  it('shows no negative line when none is negative, and the singular for one', () => {
    const first = view({ ...adminData, negativeStock: { medicines: 0 } });
    expect(screen.queryByTestId('pd-negative')).toBeNull();
    first.unmount();
    view({ ...adminData, negativeStock: { medicines: 1 } });
    expect(screen.getByTestId('pd-negative').textContent).toContain(
      '1 medicine has negative stock',
    );
  });

  it('lists what needs attention with the action buttons and a few names', () => {
    view(adminData);
    const gst = within(screen.getByTestId('pd-attention-gst'));
    expect(gst.getByText('30 medicines have no GST rate')).toBeTruthy();
    expect(gst.getByRole('link', { name: copy.attention.gstAction }).getAttribute('href')).toBe(
      '/app/pharmacy?tab=medicines#missing-gst',
    );
    const low = within(screen.getByTestId('pd-attention-low'));
    expect(low.getByText('7 medicines at or below reorder level')).toBeTruthy();
    expect(
      low.getByText('Dolo 650, Montelukast 10 mg, Azithromycin 500 mg and 4 more'),
    ).toBeTruthy();
    expect(low.getByRole('link', { name: copy.attention.lowAction })).toBeTruthy();
    expect(
      within(screen.getByTestId('pd-attention-expiring')).getByText(
        '3 batches expire within 90 days',
      ),
    ).toBeTruthy();
  });

  it('draws seven bars, today in the darker navy, and lists the top sellers with quantity and amount', () => {
    view(adminData);
    const bars = within(screen.getByTestId('pd-chart')).getAllByRole('listitem');
    expect(bars).toHaveLength(7);
    expect(bars[6]!.querySelector('.pd-bar-fill')!.className).toMatch(/is-today/);
    expect(bars[0]!.querySelector('.pd-bar-fill')!.className).not.toMatch(/is-today/);
    expect(bars[6]!.getAttribute('aria-label')).toBe('Tue 8 Dec 2026: 18.3k');
    const top = within(screen.getByTestId('pd-top-row'));
    expect(top.getByText('Dolo 650')).toBeTruthy();
    expect(top.getByText('310 tablets')).toBeTruthy();
    expect(top.getByText('₹1,240.00')).toBeTruthy();
  });

  it('shows friendly empty states, not zeros, when nothing has happened yet', () => {
    view({
      today: '2026-12-08',
      prescriptions: { waiting: 0, items: [] },
      sales: {
        bills: 0,
        totalPaise: 0,
        cashPaise: 0,
        upiPaise: 0,
        otherPaise: 0,
        creditPaise: 0,
        returnedPaise: 0,
        returnCount: 0,
      },
      lastDays: Array.from({ length: 7 }, (_, i) => ({ day: `2026-12-0${2 + i}`, netPaise: 0 })),
      topSelling: [],
      stockValuePaise: 0,
      attention: {
        missingGst: 0,
        lowStockCount: 0,
        lowStockNames: [],
        expiringCount: 0,
        expiringNames: [],
        soonDays: 90,
      },
    });
    expect(screen.getByText(copy.noSales.title)).toBeTruthy();
    expect(screen.queryByTestId('pd-card-sales')).toBeNull();
    expect(screen.getByText(copy.chart.empty)).toBeTruthy();
    expect(screen.getByText(copy.top.empty)).toBeTruthy();
    expect(screen.getByText(copy.attention.none)).toBeTruthy();
    expect(screen.getByText(copy.cards.stockValueNone)).toBeTruthy();
  });
});
