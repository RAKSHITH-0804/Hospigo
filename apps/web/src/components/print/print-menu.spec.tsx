import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PrintMenu } from '@/components/print/print-menu';
import { staffCopy } from '@/config/staff-copy';

const printMock = jest.fn(async (path: string) => {
  void path;
  return { ok: true };
});
jest.mock('@/lib/print/direct-print', () => ({
  printDirect: (path: string) => printMock(path),
  printPaths: jest.requireActual('@/lib/print/direct-print').printPaths,
}));

const apiMock = jest.fn();
jest.mock('@/lib/patients/client', () => ({
  ...jest.requireActual('@/lib/patients/client'),
  patientsApi: (...a: unknown[]) => apiMock(...a),
}));

const c = staffCopy.patients.printMenu;
const triggerName = staffCopy.patients.search.actions.print.replace('{name}', 'Vasanthi Bhat');

function setup(variant: 'icon' | 'button' = 'icon') {
  const notice = jest.fn();
  render(<PrintMenu patientId="p1" name="Vasanthi Bhat" variant={variant} onNotice={notice} />);
  return {
    notice,
    trigger: screen.getByRole('button', { name: variant === 'icon' ? triggerName : c.trigger }),
  };
}

beforeEach(() => {
  printMock.mockClear();
  apiMock.mockReset();
  apiMock.mockResolvedValue({ ok: true, data: { items: [{ id: 'v9' }], total: 1 } });
});

describe('the Print drop-down', () => {
  it('lists exactly the patient file label and the fee receipt, as menu items, in a menu outside the row', async () => {
    const { trigger } = setup();
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(trigger);
    const menu = screen.getByRole('menu', { name: c.menuLabel });
    // a portal on the page body: it can never change the height of a table row
    expect(menu.parentElement).toBe(document.body);
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain(c.fileLabel);
    expect(items[0]!.textContent).toContain('10.2 × 5.3 cm');
    expect(items[1]!.textContent).toContain(c.feeReceipt);
    await waitFor(() => expect(items[1]!.textContent).toContain('21.1 × 14.7 cm'));
    expect(document.body.textContent).not.toMatch(/token/i);
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('the file label prints directly without waiting for the last visit', async () => {
    const { trigger, notice } = setup();
    fireEvent.click(trigger);
    fireEvent.click(screen.getAllByRole('menuitem')[0]!);
    await waitFor(() => expect(printMock).toHaveBeenCalledWith('/print/patients/p1/card'));
    expect(notice).toHaveBeenCalledWith(c.printing);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the fee receipt prints the receipt of the last visit', async () => {
    const { trigger } = setup();
    fireEvent.click(trigger);
    await waitFor(() =>
      expect((screen.getAllByRole('menuitem')[1] as HTMLButtonElement).disabled).toBe(false),
    );
    expect(apiMock.mock.calls[0]![0]).toContain('/visits?page=1&pageSize=1');
    fireEvent.click(screen.getAllByRole('menuitem')[1]!);
    await waitFor(() => expect(printMock).toHaveBeenCalledWith('/print/opd/visits/v9/receipt'));
  });

  it('the fee receipt is disabled with the hint "No visit yet" when the patient has no visit', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { items: [], total: 0 } });
    const { trigger } = setup();
    fireEvent.click(trigger);
    await waitFor(() => expect(screen.getByText(c.noVisit)).toBeTruthy());
    const fee = screen.getByTestId('print-item-feeReceipt') as HTMLButtonElement;
    expect(fee.disabled).toBe(true);
    fireEvent.click(fee);
    expect(printMock).not.toHaveBeenCalled();
  });

  it('closes on Escape (focus returns to the button), on a click outside, and after a choice', async () => {
    const { trigger } = setup();
    fireEvent.click(trigger);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(trigger);
    fireEvent.click(screen.getAllByRole('menuitem')[0]!);
    expect(screen.queryByRole('menu')).toBeNull();
    await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
  });

  it('the first item takes the focus; the arrow keys, Home and End move between the enabled items', async () => {
    const { trigger } = setup();
    fireEvent.click(trigger);
    const items = screen.getAllByRole('menuitem');
    expect(document.activeElement).toBe(items[0]);
    await waitFor(() => expect((items[1] as HTMLButtonElement).disabled).toBe(false));
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: 'End' });
    expect(document.activeElement).toBe(items[1]);
  });

  it('the Down arrow on the button opens the menu; a disabled item is skipped by the arrow keys', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { items: [], total: 0 } });
    const { trigger } = setup();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const menu = screen.getByRole('menu');
    await waitFor(() => expect(screen.getByText(c.noVisit)).toBeTruthy());
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getAllByRole('menuitem')[0]);
  });

  it('the page-header variant is a labelled button, and says so when the last visit cannot be read', async () => {
    apiMock.mockResolvedValue({ ok: false, code: 'NETWORK', status: 0 });
    const { trigger } = setup('button');
    fireEvent.click(trigger);
    await waitFor(() => expect(screen.getByText(c.loadError)).toBeTruthy());
    expect((screen.getByTestId('print-item-feeReceipt') as HTMLButtonElement).disabled).toBe(true);
  });
});
