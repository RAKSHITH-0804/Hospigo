import { prefillFromPrescription } from '@/lib/pharmacy/counter-prefill';
import type { CounterMedicine } from '@/lib/pharmacy/counter-types';
import type { RxDetail, RxLine } from '@/lib/pharmacy/rx-types';

const med = (id: string, name: string, extra: Partial<CounterMedicine> = {}): CounterMedicine => ({
  id,
  code: id.toUpperCase(),
  name,
  manufacturer: null,
  schedule: 'NONE',
  unitsPerPack: 10,
  packsPerBox: null,
  canBeSoldLoose: true,
  gstRateBp: 500,
  sellableUnits: 100,
  mrpPerPackPaise: 5000,
  gstSet: true,
  canSell: true,
  blockedReason: null,
  ...extra,
});

const rxLine = (id: string, name: string, extra: Partial<RxLine> = {}): RxLine => ({
  id,
  lineNo: 1,
  medicineId: id,
  medicineName: name,
  isUnlisted: false,
  dose: '1 tablet',
  frequency: 'Once a day',
  duration: '15 days',
  instructions: null,
  prescribedUnits: 15,
  totalDose: '15 tablets',
  state: 'PENDING',
  status: 'PENDING',
  ...extra,
});

const rx = (lines: RxLine[]): RxDetail =>
  ({
    consultationId: 'c1',
    patient: { name: 'Vasanthi Bhat' },
    doctorName: 'Dr Rao',
    lines,
  }) as unknown as RxDetail;

describe('the basket of a prescription', () => {
  it('puts every sellable medicine in with the quantity worked out (15, 15 and 30 units, loose)', () => {
    const lines = [
      rxLine('glim', 'Glimepiride 1 mg'),
      rxLine('ator', 'Atorvastatin 10 mg'),
      rxLine('domp', 'Domperidone 10 mg', {
        frequency: 'Three times a day',
        duration: '10 days',
        prescribedUnits: 30,
        totalDose: '30 tablets',
      }),
    ];
    const byId = new Map(
      [
        med('glim', 'Glimepiride 1 mg'),
        med('ator', 'Atorvastatin 10 mg'),
        med('domp', 'Domperidone 10 mg'),
      ].map((m) => [m.id, m]),
    );
    const out = prefillFromPrescription(rx(lines), 'c1', byId, new Map());
    expect(out.items.map((i) => [i.medicine.name, i.unit, i.quantity])).toEqual([
      ['Glimepiride 1 mg', 'LOOSE', 15],
      ['Atorvastatin 10 mg', 'LOOSE', 15],
      ['Domperidone 10 mg', 'LOOSE', 30],
    ]);
    expect(out.items[0]!.prescribed).toBe('1 tablet, Once a day, 15 days');
    expect(out.skipped).toEqual([]);
    // the patient's phone goes to the Phone box of the bill (the pharmacist may change it)
    expect(out.patientPhone).toBe(rx(lines).patient.phone ?? undefined);
  });

  it('rounds up to whole strips when the medicine is not sold loose', () => {
    const byId = new Map([['glim', med('glim', 'Glimepiride 1 mg', { canBeSoldLoose: false })]]);
    const out = prefillFromPrescription(
      rx([rxLine('glim', 'Glimepiride 1 mg')]),
      'c1',
      byId,
      new Map(),
    );
    expect(out.items[0]).toMatchObject({ unit: 'STRIP', quantity: 2 });
  });

  it('gives the exact reason for each medicine that could not come across, one line each', () => {
    const lines = [
      rxLine('gst', 'Glimepiride 1 mg'),
      rxLine('out', 'Atorvastatin 10 mg'),
      rxLine('out2', 'Losartan 50 mg'),
      rxLine('exp', 'Metformin 500 mg'),
      rxLine('gone', 'Cetirizine 10 mg'),
      rxLine('x', 'Herbal drops', { medicineId: null, isUnlisted: true }),
      rxLine('given', 'Aspirin 75 mg', { status: 'GIVEN' }),
      rxLine('skip', 'Folic acid 5 mg', { status: 'NOT_TAKEN' }),
    ];
    const byId = new Map(
      [
        med('gst', 'Glimepiride 1 mg', {
          canSell: false,
          gstSet: false,
          gstRateBp: null,
          blockedReason: 'GST_NOT_SET',
        }),
        med('out', 'Atorvastatin 10 mg', {
          canSell: false,
          sellableUnits: 0,
          blockedReason: 'OUT_OF_STOCK',
        }),
        med('out2', 'Losartan 50 mg', {
          canSell: false,
          sellableUnits: 0,
          blockedReason: 'OUT_OF_STOCK',
        }),
        med('exp', 'Metformin 500 mg', {
          canSell: false,
          sellableUnits: 0,
          blockedReason: 'EXPIRED',
        }),
      ].map((m) => [m.id, m]),
    );
    const out = prefillFromPrescription(
      rx(lines),
      'c1',
      byId,
      new Map([['out', ['Lipvas 10', 'Atorlip 10']]]),
    );
    expect(out.items).toEqual([]);
    expect(out.skipped).toEqual([
      'Glimepiride 1 mg: GST rate not set. Ask your pharmacy admin to set it.',
      'Atorvastatin 10 mg: out of stock at this branch (same medicine in stock: Lipvas 10, Atorlip 10).',
      'Losartan 50 mg: out of stock at this branch.',
      'Metformin 500 mg: every batch here has expired or is too close to its expiry date.',
      'Cetirizine 10 mg: not available at this branch (switched off or removed).',
      'Herbal drops: not in the medicine list.',
      'Aspirin 75 mg: already given.',
      'Folic acid 5 mg: already marked (not taken or bought outside).',
    ]);
  });
});
