import { render, screen } from '@testing-library/react';
import PharmacyPage from './pharmacy/page';
import { staffCopy } from '@/config/staff-copy';

let permissions: string[] = [];
const fetchMock = jest.fn();

jest.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  RedirectType: { push: 'push', replace: 'replace' },
}));
jest.mock('@/lib/auth/guards', () => ({
  requireKind: jest.fn(async () => ({ kind: 'HOSPITAL', permissions, activeBranchId: 'b-main' })),
}));
jest.mock('@/lib/patients/server', () => ({
  fetchStaffOnServer: (...a: unknown[]) => fetchMock(...a),
  serverErrorCode: () => 'UNAVAILABLE',
}));
jest.mock('@/lib/pharmacy/stock-client', () => ({
  listOverview: jest.fn(),
  listBatches: jest.fn(),
  listReceipts: jest.fn(),
  getBatch: jest.fn(),
  adjustBatch: jest.fn(),
  getReceipt: jest.fn(),
  previewReceipt: jest.fn(),
  saveReceipt: jest.fn(),
  saveStockSettings: jest.fn(),
}));

jest.mock('@/lib/pharmacy/po-client', () => ({
  listOrders: jest.fn(async () => ({
    ok: true,
    data: { page: 1, pageSize: 25, total: 0, items: [] },
  })),
  getOrder: jest.fn(),
  createOrder: jest.fn(),
  changeOrder: jest.fn(),
  orderAction: jest.fn(),
  receiveAgainstOrder: jest.fn(),
  getPriceHistory: jest.fn(),
  getOrderSettings: jest.fn(async () => ({
    ok: true,
    data: {
      poRequiresApproval: false,
      poNumberFormat: 'PO/{FY}/{SEQ}',
      poNumberFormatDefault: 'PO/{FY}/{SEQ}',
    },
  })),
  saveOrderSettings: jest.fn(),
}));
jest.mock('@/lib/pharmacy/transfer-client', () => ({
  listTransfers: jest.fn(async () => ({
    ok: true,
    data: { page: 1, pageSize: 25, total: 0, items: [] },
  })),
  listNotices: jest.fn(async () => ({
    ok: true,
    data: { page: 1, pageSize: 25, total: 0, unread: 0, items: [] },
  })),
  getTransfer: jest.fn(),
  sendTransfer: jest.fn(),
  receiveTransfer: jest.fn(),
  listDestinations: jest.fn(),
  markNoticeRead: jest.fn(),
}));
jest.mock('@/lib/pharmacy/rx-client', () => ({
  listPrescriptions: jest.fn(async () => ({
    ok: true,
    data: { today: '2026-12-05', validDays: 3, page: 1, pageSize: 25, total: 0, items: [] },
  })),
  getPrescription: jest.fn(),
  markLine: jest.fn(),
  listViewLog: jest.fn(),
  saveValidDays: jest.fn(),
}));
jest.mock('@/lib/pharmacy/opening-client', () => ({
  listOpeningImports: jest.fn(async () => ({
    ok: true,
    data: { total: 0, page: 1, pageSize: 25, items: [] },
  })),
  getOpeningImport: jest.fn(),
  uploadOpeningImport: jest.fn(),
  approveOpeningImport: jest.fn(),
  undoOpeningImport: jest.fn(),
  openingErrorsHref: (id: string) => id,
}));

const copy = staffCopy.pharmacy;

/** The page of one list (the sidebar links to ?tab=); no tab asks for the default, the first list the person may open. */
const open = (tab?: string) =>
  PharmacyPage(tab ? { searchParams: Promise.resolve({ tab }) } : undefined);
/** Each list is a page of its own with its name as the title (the panel under it repeats the name, as designed). */
const isOpen = (title: string) => screen.queryByRole('heading', { level: 1, name: title }) !== null;

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({
    status: 'ok',
    data: { today: '2026-12-04', expiringSoonDays: 90, page: 1, pageSize: 25, total: 0, items: [] },
  });
});

describe('Pharmacy page, Stock tab (P1-4b)', () => {
  it('a person with stock.read gets the Stock tab and the overview is asked for on the server', async () => {
    permissions = ['pharmacy.stock.read'];
    render(await open('stock'));
    expect(isOpen(copy.nav.items.stock!)).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith('/pharmacy/stock/overview');
    expect(screen.queryByRole('button', { name: copy.stock.receive.button })).toBeNull();
    expect(screen.queryByLabelText(copy.stock.settings.label)).toBeNull();
  });

  it('receive and settings permissions show their controls, nothing more', async () => {
    permissions = ['pharmacy.stock.read', 'pharmacy.stock.receive', 'pharmacy.settings.write'];
    render(await open('stock'));
    expect(screen.getByRole('button', { name: copy.stock.receive.button })).toBeTruthy();
    // the days setting moved to Settings > Pharmacy: only a link stays
    expect(screen.queryByLabelText(copy.stock.settings.label)).toBeNull();
    expect(screen.getByRole('link', { name: copy.nav.changeInSettings })).toBeTruthy();
  });

  it('without stock.read there is no Stock tab and the overview is never asked for', async () => {
    permissions = ['pharmacy.register.read'];
    render(await open('stock'));
    expect(isOpen(copy.nav.items.stock!)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalledWith('/pharmacy/stock/overview');
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringMatching(/stock/));
  });

  it('a failed first load shows the calm error, not a crash', async () => {
    permissions = ['pharmacy.stock.read'];
    fetchMock.mockResolvedValue({ status: 'error' });
    render(await open('stock'));
    expect(screen.getByText(staffCopy.errors.unreachable)).toBeTruthy();
  });
});

describe('Pharmacy page, Opening stock tab (P1c)', () => {
  it('only a person who may receive stock gets the Opening stock tab', async () => {
    permissions = ['pharmacy.stock.read', 'pharmacy.stock.adjust'];
    const first = render(await open('opening'));
    expect(isOpen(copy.nav.items.opening!)).toBe(false);
    first.unmount();
    permissions = ['pharmacy.stock.read', 'pharmacy.stock.receive'];
    render(await open('opening'));
    expect(isOpen(copy.nav.items.opening!)).toBe(true);
  });
});

describe('Pharmacy page, Prescriptions tab (P2a)', () => {
  it('the Prescriptions tab comes first for a person with inbox.read, and not without it', async () => {
    permissions = ['pharmacy.inbox.read', 'pharmacy.stock.read'];
    const first = render(await open('inbox'));
    expect(isOpen(copy.nav.items.inbox!)).toBe(true);
    first.unmount();
    permissions = ['pharmacy.stock.read'];
    render(await open('inbox'));
    expect(isOpen(copy.nav.items.inbox!)).toBe(false);
  });
});

describe('Pharmacy page, print holders (P2a)', () => {
  it('a person with only the print tick gets the Prescriptions tab, without the log or the settings', async () => {
    permissions = ['pharmacy.prescriptions.print'];
    render(await open('inbox'));
    expect(isOpen(copy.nav.items.inbox!)).toBe(true);
    expect(screen.queryByRole('button', { name: copy.rx.views.log! })).toBeNull();
  });
});

describe('Pharmacy page, Transfers tab (P1c)', () => {
  it('only a person who may adjust stock gets the Transfers tab, and the stock tab alone does not give it', async () => {
    permissions = ['pharmacy.stock.read', 'pharmacy.stock.receive'];
    const first = render(await open('transfers'));
    expect(isOpen(copy.nav.items.transfers!)).toBe(false);
    first.unmount();
    permissions = ['pharmacy.stock.read', 'pharmacy.stock.adjust'];
    render(await open('transfers'));
    expect(isOpen(copy.nav.items.transfers!)).toBe(true);
  });
});

describe('Pharmacy page, Purchase orders tab (P1b)', () => {
  it('only a person who may receive stock gets the Purchase orders tab', async () => {
    permissions = ['pharmacy.stock.read', 'pharmacy.stock.adjust'];
    const first = render(await open('orders'));
    expect(isOpen(copy.nav.items.orders!)).toBe(false);
    first.unmount();
    permissions = ['pharmacy.stock.read', 'pharmacy.stock.receive'];
    render(await open('orders'));
    expect(isOpen(copy.nav.items.orders!)).toBe(true);
  });
});
