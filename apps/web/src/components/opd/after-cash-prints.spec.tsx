import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AfterCashPrints, type AfterCashItem } from '@/components/opd/after-cash-prints';
import { staffCopy } from '@/config/staff-copy';

const printMock = jest.fn(async (path: string) => {
  void path;
});
jest.mock('@/lib/print/direct-print', () => ({
  printDirect: (path: string) => printMock(path),
}));

const copy = staffCopy.opd.afterCash;
const items: AfterCashItem[] = [
  { key: 'token', title: copy.visitToken, detail: 'Token T22 · small slip', path: '/t' },
  { key: 'receipt', title: copy.feeReceipt, detail: copy.feeReceiptDetail, path: '/r' },
  { key: 'label', title: copy.fileLabel, detail: copy.fileLabelDetail, path: '/l' },
];

beforeEach(() => printMock.mockClear());

describe('the prints after Take cash', () => {
  it('shows one row per document, each with its own Print button, and Print all (3)', () => {
    render(<AfterCashPrints items={items} />);
    expect(screen.getByRole('button', { name: 'Print all (3)' })).toBeTruthy();
    for (const item of items) {
      expect(screen.getByRole('button', { name: `Print ${item.title}` })).toBeTruthy();
    }
    expect(screen.getByText(copy.printHint)).toBeTruthy();
  });

  it('one Print prints only that document and marks it Sent to printer', async () => {
    render(<AfterCashPrints items={items} />);
    fireEvent.click(screen.getByRole('button', { name: `Print ${copy.feeReceipt}` }));
    await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
    expect(printMock).toHaveBeenCalledWith('/r');
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.getAllByText(copy.sent)).toHaveLength(1);
  });

  it('Print all prints the three, in order', async () => {
    render(<AfterCashPrints items={items} />);
    fireEvent.click(screen.getByRole('button', { name: 'Print all (3)' }));
    await waitFor(() => expect(printMock).toHaveBeenCalledTimes(3));
    expect(printMock.mock.calls.map((c) => c[0])).toEqual(['/t', '/r', '/l']);
    await waitFor(() => expect(screen.getAllByText(copy.sent)).toHaveLength(3));
  });
});
