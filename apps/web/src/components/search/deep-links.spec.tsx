import { act, render, screen } from '@testing-library/react';
import { ReceiptsList } from '@/components/investigations/receipts-list';
import { BillsScreen } from '@/components/pharmacy/bills-screen';
import { MedicinesScreen } from '@/components/pharmacy/medicines-screen';

let mockSearch = new URLSearchParams();
jest.mock('next/navigation', () => ({
  useSearchParams: () => mockSearch,
  usePathname: () => '/app/pharmacy',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
}));

const fetchMock = jest.fn();
const urls = () => fetchMock.mock.calls.map((c) => c[0] as string);
const EMPTY = { items: [], total: 0, page: 1, pageSize: 20 };

beforeEach(() => {
  jest.useFakeTimers();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => jest.useRealTimers());

const settle = () =>
  act(async () => {
    jest.advanceTimersByTime(1000);
  });

describe('a record chosen in the search opens on its screen', () => {
  it('a pharmacy bill: the bill window', async () => {
    mockSearch = new URLSearchParams('tab=bills&bill=sale_1');
    render(<BillsScreen initial={EMPTY} mineOnly={false} canReturn={false} />);
    await settle();
    expect(urls()).toEqual(['/api/staff/pharmacy/billing/sales/sale_1']);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('a bill id that is not an id is never put into an address', async () => {
    mockSearch = new URLSearchParams('tab=bills&bill=..%2Fdues');
    render(<BillsScreen initial={EMPTY} mineOnly={false} canReturn={false} />);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a medicine: the list asked for its code', async () => {
    mockSearch = new URLSearchParams('tab=medicines&find=ASP75');
    render(
      <MedicinesScreen
        initial={{ ...EMPTY, branches: [], units: [], packUnits: [], schedules: [] } as never}
        initialErrorCode={null}
        canWrite={false}
        activeBranchId="b1"
      />,
    );
    await settle();
    expect(urls()).toEqual(['/api/staff/pharmacy/medicines?q=ASP75']);
  });

  it('a test or scan bill: the receipts asked for its number', async () => {
    mockSearch = new URLSearchParams('tab=receipts&find=T-12');
    render(<ReceiptsList initial={EMPTY} initialErrorCode={null} canRefund={false} />);
    await settle();
    expect(urls()).toEqual(['/api/staff/radiology/investigations/receipts?q=T-12']);
  });
});
