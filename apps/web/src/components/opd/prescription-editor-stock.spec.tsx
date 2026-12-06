import { render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { PrescriptionEditor } from '@/components/opd/prescription-editor';
import { staffCopy } from '@/config/staff-copy';
import { emptyRxRow, type RxDraft } from '@/lib/opd/prescription-draft';

const availabilityMock = jest.fn();
jest.mock('@/lib/pharmacy/availability-client', () => ({
  getAvailability: (...a: unknown[]) => availabilityMock(...a),
}));

const search = { minChars: 2, debounceMs: 300, limit: 10 };
const listed = (over: Partial<RxDraft> = {}): RxDraft => ({
  ...emptyRxRow(1),
  medicineId: 'med-1',
  medicineName: 'Paracetamol 500',
  dose: '1 tablet',
  frequency: 'twice a day',
  duration: '5 days',
  ...over,
});

function Harness({
  initial,
  stockCheck,
  readOnly = false,
}: {
  initial: RxDraft[];
  stockCheck?: boolean;
  readOnly?: boolean;
}) {
  const [rows, setRows] = useState<RxDraft[]>(initial);
  const next = useRef(100);
  return (
    <PrescriptionEditor
      rows={rows}
      onChange={setRows}
      nextId={() => next.current++}
      readOnly={readOnly}
      search={search}
      stockCheck={stockCheck}
    />
  );
}

beforeEach(() => {
  availabilityMock.mockReset();
  availabilityMock.mockResolvedValue({
    ok: true,
    data: {
      today: '2026-12-05',
      items: [
        {
          medicineId: 'med-1',
          availableUnits: 30,
          available: { boxes: 0, packs: 3, units: 0 },
          inStock: true,
          offForBranch: false,
          unit: 'TABLET',
          packUnit: 'STRIP',
          unitsPerPack: 10,
          packsPerBox: null,
        },
      ],
    },
  });
});

describe('the prescription box with the stock check', () => {
  it('shows the stock of a picked medicine when the check is on', async () => {
    render(<Harness initial={[listed()]} stockCheck />);
    expect(await screen.findByText(/In stock here: 3 strips/)).toBeTruthy();
    expect(availabilityMock).toHaveBeenCalledTimes(1);
  });

  it('shows nothing and asks nothing when the check is off (Pharmacy off, or no permission)', () => {
    render(<Harness initial={[listed()]} />);
    expect(screen.queryByText(/In stock here/)).toBeNull();
    expect(screen.queryByText(staffCopy.pharmacy.availability.checking)).toBeNull();
    expect(availabilityMock).not.toHaveBeenCalled();
  });

  it('asks nothing for a typed (unlisted) medicine, a line with no medicine yet, or the read-only view', async () => {
    render(
      <Harness
        initial={[
          listed({ id: 1, mode: 'FREE', medicineId: null, medicineName: 'Homemade syrup' }),
          emptyRxRow(2),
        ]}
        stockCheck
      />,
    );
    expect(availabilityMock).not.toHaveBeenCalled();
    render(<Harness initial={[listed()]} stockCheck readOnly />);
    expect(availabilityMock).not.toHaveBeenCalled();
  });
});
