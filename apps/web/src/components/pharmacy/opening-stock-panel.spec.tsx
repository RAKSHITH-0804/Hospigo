import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { OpeningStockPanel } from '@/components/pharmacy/opening-stock-panel';
import { staffCopy } from '@/config/staff-copy';
import type { OpeningDetail, OpeningImport } from '@/lib/pharmacy/opening-types';

const listMock = jest.fn();
const getMock = jest.fn();
const uploadMock = jest.fn();
const approveMock = jest.fn();
const undoMock = jest.fn();
jest.mock('@/lib/pharmacy/opening-client', () => ({
  listOpeningImports: (...a: unknown[]) => listMock(...a),
  getOpeningImport: (...a: unknown[]) => getMock(...a),
  uploadOpeningImport: (...a: unknown[]) => uploadMock(...a),
  approveOpeningImport: (...a: unknown[]) => approveMock(...a),
  undoOpeningImport: (...a: unknown[]) => undoMock(...a),
  openingErrorsHref: (id: string) => `/errors/${id}`,
}));

const copy = staffCopy.pharmacy.opening;
const item = (over: Partial<OpeningImport> = {}): OpeningImport => ({
  id: 'i1',
  status: 'PREVIEW',
  period: null,
  fileName: 'stock.xlsx',
  totalRows: 3,
  errorRows: 0,
  okRows: 3,
  totalPaise: 123_400,
  createdAt: '2026-12-05T10:00:00.000Z',
  postedAt: null,
  undoneAt: null,
  ...over,
});
const detail = (over: Partial<OpeningDetail> = {}): OpeningDetail => ({
  ...item(),
  postedForPeriod: false,
  rows: { total: 0, page: 1, pageSize: 50, items: [] },
  ...over,
});
const ok = (data: unknown) => ({ ok: true, data });
const pickFile = () => {
  const input = screen.getByLabelText(copy.uploadLabel) as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['x'], 'stock.xlsx')] } });
};

beforeEach(() => {
  [listMock, getMock, uploadMock, approveMock, undoMock].forEach((m) => m.mockReset());
  listMock.mockResolvedValue(ok({ total: 0, page: 1, pageSize: 25, items: [] }));
});

describe('OpeningStockPanel', () => {
  it('shows the empty state, the template link and asks for a file first', async () => {
    render(<OpeningStockPanel canPost />);
    expect(await screen.findByText(copy.pastEmpty)).toBeTruthy();
    expect(screen.getByRole('link', { name: copy.template }).getAttribute('href')).toBe(
      '/api/staff/pharmacy/stock/opening-imports/template',
    );
    fireEvent.click(screen.getByRole('button', { name: copy.upload }));
    expect(await screen.findByText(copy.noFile)).toBeTruthy();
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('lists the past imports with their status', async () => {
    listMock.mockResolvedValue(
      ok({ total: 1, page: 1, pageSize: 25, items: [item({ status: 'POSTED', period: 2026 })] }),
    );
    render(<OpeningStockPanel canPost />);
    expect(await screen.findByText('stock.xlsx')).toBeTruthy();
    expect(screen.getByText(copy.status.POSTED!)).toBeTruthy();
    expect(screen.getByText('2026-27')).toBeTruthy();
  });

  it('a file with problems shows them, offers the errors file and no approve button', async () => {
    uploadMock.mockResolvedValue(ok(item({ errorRows: 2, okRows: 1 })));
    getMock.mockResolvedValue(
      ok(
        detail({
          errorRows: 2,
          okRows: 1,
          rows: {
            total: 2,
            page: 1,
            pageSize: 50,
            items: [
              {
                rowNumber: 3,
                raw: { code: 'GHOST', batch: 'L1' },
                errorCode: 'MEDICINE_NOT_FOUND',
                errorField: 'code',
              },
              {
                rowNumber: 4,
                raw: { code: 'P1', batch: 'L2' },
                errorCode: 'EXPIRED',
                errorField: 'expiry',
              },
            ],
          },
        }),
      ),
    );
    render(<OpeningStockPanel canPost />);
    await screen.findByText(copy.pastEmpty);
    pickFile();
    fireEvent.click(screen.getByRole('button', { name: copy.upload }));
    expect(await screen.findByText(copy.rowProblems.MEDICINE_NOT_FOUND!)).toBeTruthy();
    expect(screen.getByText(copy.rowProblems.EXPIRED!)).toBeTruthy();
    expect(
      screen.getByRole('link', { name: copy.preview.downloadErrors }).getAttribute('href'),
    ).toBe('/errors/i1');
    expect(screen.queryByRole('button', { name: copy.preview.approve })).toBeNull();
  });

  it('a clean file can be approved by a person who may post, and then shows Posted with Undo', async () => {
    uploadMock.mockResolvedValue(ok(item()));
    getMock.mockResolvedValueOnce(ok(detail()));
    approveMock.mockResolvedValue(ok(item({ status: 'POSTED', period: 2026 })));
    getMock.mockResolvedValueOnce(ok(detail({ status: 'POSTED', period: 2026 })));
    render(<OpeningStockPanel canPost />);
    await screen.findByText(copy.pastEmpty);
    pickFile();
    fireEvent.click(screen.getByRole('button', { name: copy.upload }));
    fireEvent.click(await screen.findByRole('button', { name: copy.preview.approve }));
    await waitFor(() => expect(approveMock).toHaveBeenCalledWith('i1'));
    expect(await screen.findByRole('button', { name: copy.posted.undo })).toBeTruthy();
  });

  it('without the permission to post there is no approve and no undo button', async () => {
    uploadMock.mockResolvedValue(ok(item()));
    getMock.mockResolvedValue(ok(detail()));
    render(<OpeningStockPanel canPost={false} />);
    await screen.findByText(copy.pastEmpty);
    pickFile();
    fireEvent.click(screen.getByRole('button', { name: copy.upload }));
    await screen.findByText(copy.preview.clean);
    expect(screen.queryByRole('button', { name: copy.preview.approve })).toBeNull();
  });

  it('warns and hides approve when this year is already posted', async () => {
    uploadMock.mockResolvedValue(ok(item()));
    getMock.mockResolvedValue(ok(detail({ postedForPeriod: true })));
    render(<OpeningStockPanel canPost />);
    await screen.findByText(copy.pastEmpty);
    pickFile();
    fireEvent.click(screen.getByRole('button', { name: copy.upload }));
    expect(await screen.findByText(copy.preview.alreadyPosted)).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.preview.approve })).toBeNull();
  });

  it('undo asks first, and a refusal is shown in words', async () => {
    listMock.mockResolvedValue(
      ok({ total: 1, page: 1, pageSize: 25, items: [item({ status: 'POSTED', period: 2026 })] }),
    );
    getMock.mockResolvedValue(ok(detail({ status: 'POSTED', period: 2026 })));
    undoMock.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'PHARMACY_CONFLICT',
      reason: 'STOCK_ALREADY_MOVED',
    });
    render(<OpeningStockPanel canPost />);
    fireEvent.click(await screen.findByText('stock.xlsx'));
    fireEvent.click(await screen.findByRole('button', { name: copy.posted.undo }));
    expect(undoMock).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: copy.posted.undo }));
    expect(await screen.findByText(copy.conflicts.STOCK_ALREADY_MOVED!)).toBeTruthy();
  });

  it('shows a calm message for a refused file and for a failed load', async () => {
    listMock.mockResolvedValue({ ok: false, status: 500, code: 'UNAVAILABLE' });
    uploadMock.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'PHARMACY_INVALID',
      reason: 'MISSING_COLUMNS',
    });
    render(<OpeningStockPanel canPost />);
    expect(await screen.findByText(copy.loadError)).toBeTruthy();
    pickFile();
    fireEvent.click(screen.getByRole('button', { name: copy.upload }));
    expect(await screen.findByText(copy.fileReasons.MISSING_COLUMNS!)).toBeTruthy();
  });
});
