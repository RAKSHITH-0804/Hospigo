import { render, screen, waitFor } from '@testing-library/react';
import { DashboardInsights } from '@/components/dashboard/dashboard-insights';
import { staffCopy } from '@/config/staff-copy';
import type { DashboardSummary } from '@/lib/dashboard/types';

const copy = staffCopy.dashboard.insights;

const base = (over: Partial<DashboardSummary> = {}): DashboardSummary => ({
  branchId: 'b1',
  sections: { money: true, queue: true, vitals: false, doctor: false, approvals: false },
  today: {
    registrations: 3,
    visits: 9,
    waiting: 4,
    completed: 5,
    longWaiting: 2,
    longWaitMinutes: 30,
    collectionPaise: 250000,
  },
  trend: Array.from({ length: 14 }, (_, i) => ({
    date: `2026-11-${String(i + 10).padStart(2, '0')}`,
    visits: i,
    collectionPaise: i * 1000,
  })),
  paymentMix: [{ mode: 'Cash', code: 'CASH', amountPaise: 1000 }],
  topDoctors: [{ doctor: 'Dr. Rao', doctorCode: 'd1', visits: 7 }],
  vitals: null,
  doctor: null,
  pendingApprovals: null,
  ...over,
});

describe('DashboardInsights', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });
  const reply = (body: unknown, ok = true) => {
    global.fetch = jest.fn().mockResolvedValue({
      ok,
      json: async () => body,
    }) as unknown as typeof fetch;
  };

  it('shows the real numbers, the money block and the charts', async () => {
    reply(base());
    render(<DashboardInsights />);
    await waitFor(() => expect(screen.getByText(copy.visitsToday)).toBeTruthy());
    // the first and last day are named under the line; each point has a hover tip with the full date and the value
    expect(screen.getAllByText('14 days ago').length).toBeGreaterThan(0);
    expect(screen.getAllByText(copy.today).length).toBeGreaterThan(0);
    expect(document.querySelector('[data-tip="10 Nov 2026: 0"]')).toBeTruthy();
    expect(screen.getByText(copy.visitsTrendCaption)).toBeTruthy();
    expect(screen.getByText(copy.collectionTrend)).toBeTruthy();
    expect(screen.getByText(/Dr\. Rao/)).toBeTruthy();
    expect(screen.queryByText(copy.approvals)).toBeNull();
  });

  it('leaves out the blocks the person may not see', async () => {
    reply(
      base({
        sections: { money: false, queue: true, vitals: false, doctor: true, approvals: false },
        today: {
          registrations: 1,
          visits: 2,
          waiting: 1,
          completed: 1,
          longWaiting: null,
          longWaitMinutes: 30,
          collectionPaise: null,
        },
        doctor: { myWaiting: 1, mySeenToday: 1 },
      }),
    );
    render(<DashboardInsights />);
    await waitFor(() => expect(screen.getByText(copy.myWaiting)).toBeTruthy());
    expect(screen.queryByText(copy.collection)).toBeNull();
    expect(screen.queryByText(copy.collectionTrend)).toBeNull();
  });

  it('says so when there are no visits, and shows one plain message when the call fails', async () => {
    reply(base({ trend: base().trend.map((t) => ({ ...t, visits: 0 })) }));
    const { unmount } = render(<DashboardInsights />);
    await waitFor(() => expect(screen.getByText(copy.empty)).toBeTruthy());
    unmount();
    reply({}, false);
    render(<DashboardInsights />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(copy.failed));
  });
});

describe('New patients today', () => {
  const sectionsOff = {
    money: false,
    queue: false,
    vitals: false,
    doctor: false,
    approvals: false,
  };
  afterEach(() => {
    global.fetch = originalFetchForNewPatients;
  });
  const originalFetchForNewPatients = global.fetch;

  it('is left out for a person with no queue, money or patient-list right (a scan technician, a counter)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => base({ sections: sectionsOff }),
    }) as unknown as typeof fetch;
    render(<DashboardInsights permissions={[]} />);
    await waitFor(() => expect(document.querySelector('.dash-insights')).toBeTruthy());
    expect(screen.queryByText(copy.registrations)).toBeNull();
  });

  it('stays for the reception (queue) and for a person who may open the patient list', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => base({ sections: { ...sectionsOff, queue: true } }),
    }) as unknown as typeof fetch;
    const first = render(<DashboardInsights permissions={[]} />);
    await waitFor(() => expect(screen.getByText(copy.registrations)).toBeTruthy());
    first.unmount();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => base({ sections: sectionsOff }),
    }) as unknown as typeof fetch;
    render(<DashboardInsights permissions={['patients.registry.read']} />);
    await waitFor(() => expect(screen.getByText(copy.registrations)).toBeTruthy());
  });
});

describe('Attention required', () => {
  it('lists only real things that wait, with the long waits', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () =>
        base({
          sections: { money: true, queue: true, vitals: true, doctor: false, approvals: true },
          vitals: { waiting: 3, recordedToday: 1 },
          pendingApprovals: 2,
        }),
    }) as unknown as typeof fetch;
    render(<DashboardInsights />);
    await waitFor(() => expect(screen.getByText(staffCopy.dashboard.attention.title)).toBeTruthy());
    expect(screen.getByText(/2 refund or cancel requests/)).toBeTruthy();
    expect(screen.getByText(/3 patients waiting for vitals/)).toBeTruthy();
    expect(screen.getByText(/2 patients waiting more than 30 minutes/)).toBeTruthy();
  });
});

describe('Clickable blocks and charts', () => {
  it('a block and a chart lead to the screens the person may open, and nowhere else', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => base(),
    }) as unknown as typeof fetch;
    const { unmount } = render(
      <DashboardInsights permissions={['opd.queue.read', 'opd.reports.read']} />,
    );
    await waitFor(() => expect(screen.getByText(copy.visitsToday)).toBeTruthy());
    expect(screen.getByText(copy.visitsToday).closest('a')?.getAttribute('href')).toBe('/app/opd');
    expect(screen.getByText(copy.collection).closest('a')?.getAttribute('href')).toBe(
      '/app/billing/collection',
    );
    expect(
      document.querySelector('a[href="/app/billing/collection?date=2026-11-10"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('a[href="/app/billing/collection?paymentMode=CASH"]'),
    ).not.toBeNull();
    expect(document.querySelector('a[href="/app/billing/collection?doctor=d1"]')).not.toBeNull();
    unmount();
    render(<DashboardInsights permissions={[]} />);
    await waitFor(() => expect(screen.getByText(copy.visitsToday)).toBeTruthy());
    expect(screen.getByText(copy.visitsToday).closest('a')).toBeNull();
    expect(document.querySelector('a[href^="/app/billing/collection"]')).toBeNull();
  });

  it('links nothing to the daily collection where the Billing module is off', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => base(),
    }) as unknown as typeof fetch;
    render(<DashboardInsights permissions={['opd.reports.read']} billingOn={false} />);
    await waitFor(() => expect(screen.getByText(copy.visitsToday)).toBeTruthy());
    expect(document.querySelector('a[href^="/app/billing/collection"]')).toBeNull();
  });
});

describe('a day with more money returned than taken', () => {
  const originalFetchForRefunds = global.fetch;
  afterEach(() => {
    global.fetch = originalFetchForRefunds;
  });

  it('keeps the minus sign in the words and draws the point on the baseline, not outside the card', async () => {
    const body = base();
    body.trend[13] = { date: '2026-11-23', visits: 1, collectionPaise: -500_000 };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => body,
    }) as unknown as typeof fetch;
    render(<DashboardInsights />);
    await waitFor(() =>
      expect(document.querySelector('[data-tip^="23 Nov 2026: -"]')).not.toBeNull(),
    );
    const money = document.querySelectorAll('.chart-line')[1]!;
    const last = money.getAttribute('points')!.split(' ').at(-1)!;
    // the chart is drawn in a 100 by 100 box: the baseline is 100
    expect(Number(last.split(',')[1])).toBe(100);
  });
});

describe('a person who works only in a module, and a phone', () => {
  const originalFetchForModules = global.fetch;
  const originalMatchMedia = window.matchMedia;
  afterEach(() => {
    global.fetch = originalFetchForModules;
    window.matchMedia = originalMatchMedia;
  });
  const reply = (body: unknown) => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => body,
    }) as unknown as typeof fetch;
  };
  const nothing = {
    sections: { money: false, queue: false, vitals: false, doctor: false, approvals: false },
    trend: [],
    paymentMix: [],
    topDoctors: [],
  };
  const hrefs = () =>
    Array.from(document.querySelectorAll('[data-testid="home-quick"] a'), (a) =>
      a.getAttribute('href'),
    );

  it('gets the tiles of the module menu they may open, only where the module is on', async () => {
    reply(base(nothing));
    const { unmount } = render(
      <DashboardInsights
        permissions={['radiology.worklist.read', 'radiology.scan.perform']}
        modules={['RADIOLOGY']}
      />,
    );
    await waitFor(() => expect(hrefs()).toEqual(['/app/radiology/worklist', '/app/radiology']));
    unmount();
    render(<DashboardInsights permissions={['radiology.worklist.read']} modules={[]} />);
    await waitFor(() => expect(document.querySelector('.dash-insights')).toBeTruthy());
    expect(hrefs()).toEqual([]);
  });

  it('keeps the hospital links for a person who has them: no module tiles are added', async () => {
    reply(base());
    render(
      <DashboardInsights
        permissions={['opd.queue.read', 'pharmacy.stock.read']}
        modules={['PHARMACY']}
      />,
    );
    await waitFor(() => expect(hrefs()).toEqual(['/app/opd']));
  });

  it('puts what waits above the numbers on a phone, and below them elsewhere', async () => {
    const attentionIsFirst = () =>
      document.querySelector('.dash-insights')!.firstElementChild!.matches('.dash-attention');
    reply(base());
    const first = render(<DashboardInsights />);
    await waitFor(() => expect(screen.getByText(staffCopy.dashboard.attention.title)).toBeTruthy());
    expect(attentionIsFirst()).toBe(false);
    first.unmount();
    window.matchMedia = jest.fn().mockReturnValue({
      matches: true,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }) as unknown as typeof window.matchMedia;
    reply(base());
    render(<DashboardInsights />);
    await waitFor(() => expect(screen.getByText(staffCopy.dashboard.attention.title)).toBeTruthy());
    expect(attentionIsFirst()).toBe(true);
    expect(screen.getAllByText(staffCopy.dashboard.attention.title)).toHaveLength(1);
  });
});
