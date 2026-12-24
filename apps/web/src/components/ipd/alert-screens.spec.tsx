import { render, screen, within } from '@testing-library/react';
import { AdmissionsList } from '@/components/ipd/admissions-list';
import { IpdDashboard } from '@/components/ipd/ipd-dashboard';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import type { AdmissionList, IpdCounts } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

jest.mock('@/lib/ipd/client', () => ({ ipdGet: jest.fn(), ipdSend: jest.fn() }));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), back: jest.fn() }),
  usePathname: () => '/app/ipd',
}));

const copy = staffCopy.ipd.dashboard;

const counts: IpdCounts = {
  bedsInUse: 2,
  free: 3,
  cleaning: 0,
  admittedToday: 1,
  waiting: 0,
  admissionsByDay: [],
};

const view = (extra: Partial<IpdCounts>, canReadAdmissions = true) => (
  <IpdDashboard
    counts={{ ...counts, ...extra }}
    rooms={null}
    subtitle="Hubballi"
    canAdmit={false}
    canReadAdmissions={canReadAdmissions}
  />
);

describe('money today and what waits on the IPD dashboard', () => {
  it('shows neither money nor money work to someone the API gives no figures', () => {
    render(view({}));
    expect(screen.queryByRole('region', { name: copy.moneyTitle })).toBeNull();
    expect(screen.queryByRole('link', { name: copy.openApprovals })).toBeNull();
    expect(screen.getByText(copy.nothing)).toBeTruthy();
  });

  it('shows the three money figures and links each waiting row to its screen', () => {
    render(
      view({
        money: { depositsPaise: 500_000, refundsPaise: 20_000, discountsPaise: 3_000 },
        refundsToApprove: 2,
        tallyDaysToSign: 4,
        tallyDaysMine: true,
      }),
    );
    const money = screen.getByRole('region', { name: copy.moneyTitle });
    for (const paise of [500_000, 20_000, 3_000]) {
      expect(within(money).getByText(formatPaise(paise))).toBeTruthy();
    }
    expect(screen.getByText(fill(copy.refundsLine, { n: '2' }))).toBeTruthy();
    expect(screen.getByRole('link', { name: copy.openApprovals }).getAttribute('href')).toBe(
      '/app/ipd/refunds',
    );
    expect(screen.getByRole('link', { name: copy.openTally }).getAttribute('href')).toBe(
      '/app/ipd/tally',
    );
  });

  it("sends the branch's waiting days to the admissions, not to someone's own list to sign", () => {
    render(view({ tallyDaysToSign: 1, tallyDaysMine: false }));
    expect(screen.getByText(fill(copy.tallyWaitingLine, { n: '1' }))).toBeTruthy();
    expect(screen.getByRole('link', { name: copy.openAdmissions }).getAttribute('href')).toBe(
      '/app/ipd/admissions',
    );
    expect(screen.queryByRole('link', { name: copy.openTally })).toBeNull();
  });

  it('gives no link to a screen the person may not open', () => {
    render(view({ tallyDaysToSign: 1, tallyDaysMine: false }, false));
    expect(screen.getByText(fill(copy.tallyWaitingLine, { n: '1' }))).toBeTruthy();
    expect(screen.queryByRole('link', { name: copy.openAdmissions })).toBeNull();
  });
});

describe('the bill alert on the admissions list', () => {
  const list: AdmissionList = {
    items: [
      {
        id: 'adm-1',
        ipNumber: '2026/0001',
        patientName: 'Suresh Patil',
        uhid: '2627/00001',
        consultantName: 'Dr. Prakash Rao',
        admittedAt: '2026-11-22T06:00:00.000Z',
        status: 'ADMITTED',
        insured: false,
        bed: null,
        billAlert: true,
      },
    ],
    total: 1,
    insuredInHospital: 0,
    page: 1,
    pageSize: 25,
  };

  it('marks the row only when the API says so', () => {
    const show = (initial: AdmissionList) =>
      render(
        <AdmissionsList initial={initial} initialErrorCode={null} doctors={[]} categories={[]} />,
      );
    const { unmount } = show(list);
    expect(screen.getByText(staffCopy.ipd.money.billAlert)).toBeTruthy();
    unmount();
    show({ ...list, items: [{ ...list.items[0]!, billAlert: false }] });
    expect(screen.queryByText(staffCopy.ipd.money.billAlert)).toBeNull();
  });
});
