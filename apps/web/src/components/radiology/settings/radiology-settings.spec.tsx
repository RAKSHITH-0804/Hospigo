import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConsumablesScreen } from '@/components/radiology/settings/consumables-screen';
import { ScansScreen } from '@/components/radiology/settings/scans-screen';
import { staffCopy } from '@/config/staff-copy';
import { createScan, adjustConsumable } from '@/lib/radiology/client';
import type { ConsumablesResponse, ScansResponse } from '@/lib/radiology/types';

jest.mock('@/lib/radiology/client', () => ({
  listScans: jest.fn(),
  createScan: jest.fn(),
  updateScan: jest.fn(),
  listConsumables: jest.fn(),
  createConsumable: jest.fn(),
  updateConsumable: jest.fn(),
  adjustConsumable: jest.fn(),
}));

const scansCopy = staffCopy.radiology.scans;
const conCopy = staffCopy.radiology.consumables;

const scans = (enabled: string[]): ScansResponse => ({
  items: [
    {
      id: 's1',
      code: 'XR-CHEST',
      name: 'X-ray chest PA view',
      modality: 'XRAY',
      active: true,
      contrastPossible: false,
      preparationNote: null,
      pricePaise: 40000,
      priceFrom: '2026-01-01T00:00:00.000Z',
      nextPricePaise: null,
      nextFrom: null,
    },
  ],
  total: 1,
  page: 1,
  pageSize: 25,
  modalities: ['XRAY', 'USG', 'CT'].map((code) => ({ code, enabled: enabled.includes(code) })),
});

describe('Scans and prices screen', () => {
  it('lists the scans with the kind in words and the current price', () => {
    render(
      <ScansScreen initial={scans(['XRAY'])} initialErrorCode={null} canWrite canUpload={false} />,
    );
    expect(screen.getByText('X-ray chest PA view')).toBeTruthy();
    expect(screen.getAllByText(staffCopy.radiology.modalities.XRAY!).length).toBeGreaterThan(0);
    expect(screen.getByText(/400/)).toBeTruthy();
  });

  it('cannot add a scan while Indigo has switched on no kind of scan, and says why', () => {
    render(<ScansScreen initial={scans([])} initialErrorCode={null} canWrite canUpload={false} />);
    expect(
      (screen.getByRole('button', { name: scansCopy.add }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText(scansCopy.noKinds)).toBeTruthy();
  });

  it('shows no Add or Change button to a person who may only read', () => {
    render(
      <ScansScreen
        initial={scans(['XRAY'])}
        initialErrorCode={null}
        canWrite={false}
        canUpload={false}
      />,
    );
    expect(screen.queryByRole('button', { name: scansCopy.add })).toBeNull();
    expect(screen.queryByRole('button', { name: /Change/ })).toBeNull();
  });

  it('sends the price in paise and shows the calm sentence when the API refuses the kind', async () => {
    (createScan as jest.Mock).mockResolvedValue({
      ok: false,
      status: 409,
      code: 'RADIOLOGY_CONFLICT',
      reason: 'MODALITY_NOT_ENABLED',
    });
    render(<ScansScreen initial={scans(['XRAY'])} initialErrorCode={null} canWrite canUpload />);
    fireEvent.click(screen.getByRole('button', { name: scansCopy.add }));
    fireEvent.change(screen.getByLabelText(scansCopy.labels.code), { target: { value: 'XR-NEW' } });
    fireEvent.change(screen.getByLabelText(scansCopy.labels.name), {
      target: { value: 'New scan' },
    });
    fireEvent.change(screen.getByLabelText(new RegExp(scansCopy.labels.price.slice(0, 5))), {
      target: { value: '250.50' },
    });
    fireEvent.click(screen.getByRole('button', { name: scansCopy.save }));
    await waitFor(() => expect(createScan).toHaveBeenCalled());
    expect((createScan as jest.Mock).mock.calls[0][0]).toMatchObject({
      code: 'XR-NEW',
      modality: 'XRAY',
      pricePaise: 25050,
    });
    expect(
      await screen.findByText(staffCopy.radiology.errors.conflicts.MODALITY_NOT_ENABLED!),
    ).toBeTruthy();
  });
});

const items: ConsumablesResponse = {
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
  total: 1,
  page: 1,
  pageSize: 25,
};

describe('Contrast and film screen', () => {
  it('shows the count with its unit and a Low badge', () => {
    render(<ConsumablesScreen initial={items} initialErrorCode={null} canManage canAdjust />);
    expect(screen.getByText('4 BOTTLE')).toBeTruthy();
    expect(screen.getByText(conCopy.low)).toBeTruthy();
  });

  it('a person who may not adjust sees no Correct the count button', () => {
    render(
      <ConsumablesScreen
        initial={items}
        initialErrorCode={null}
        canManage={false}
        canAdjust={false}
      />,
    );
    expect(screen.queryByRole('button', { name: /Correct the count/ })).toBeNull();
  });

  it('refuses a count change that is not a whole number before calling the API, and sends the reason with a good one', async () => {
    (adjustConsumable as jest.Mock).mockResolvedValue({ ok: true, data: items.items[0] });
    render(<ConsumablesScreen initial={items} initialErrorCode={null} canManage canAdjust />);
    fireEvent.click(screen.getByRole('button', { name: /Correct the count/ }));
    fireEvent.change(screen.getByLabelText(conCopy.labels.delta), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: conCopy.apply }));
    expect(adjustConsumable).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(conCopy.labels.delta), { target: { value: '-3' } });
    fireEvent.change(screen.getByLabelText(conCopy.labels.reason), {
      target: { value: 'Two bottles broken, one expired' },
    });
    fireEvent.click(screen.getByRole('button', { name: conCopy.apply }));
    await waitFor(() =>
      expect(adjustConsumable).toHaveBeenCalledWith('c1', {
        delta: -3,
        reason: 'Two bottles broken, one expired',
      }),
    );
  });
});
