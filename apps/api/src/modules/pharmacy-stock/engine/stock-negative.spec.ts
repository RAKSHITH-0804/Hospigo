import { isSellableBatch } from '../../pharmacy-billing/pharmacy-expiry-window';
import { offsetPlan, shortfallVerdict } from './stock-negative';

const b = (id: string, expiryDate: string, quantityOnHand: number, day = 1) => ({
  id,
  expiryDate,
  quantityOnHand,
  createdAt: new Date(`2026-01-0${day}T00:00:00Z`),
});

describe('where a sale shortfall goes', () => {
  const today = '2026-12-10';
  // the expiry stop window of a normal sale: 3 months
  const sellable =
    (months = 3) =>
    (expiry: string) =>
      isSellableBatch(expiry, today, months);

  it('takes the first batch a normal sale would use: the nearest expiry outside the stop window', () => {
    const v = shortfallVerdict({
      schedule: 'NONE',
      today,
      isSellable: sellable(),
      candidates: [
        b('late', '2028-06-30', 50),
        b('soon', '2027-03-31', 0),
        b('old', '2026-11-30', 5),
      ],
    });
    expect(v).toMatchObject({ ok: true, batch: { id: 'soon' } });
  });

  it('a batch inside the stop window (3 months) is skipped, even when it is the earliest and not expired', () => {
    const v = shortfallVerdict({
      schedule: 'NONE',
      today,
      isSellable: sellable(3),
      candidates: [b('inwindow', '2027-01-31', 5), b('later', '2027-09-30', 0)],
    });
    expect(v).toMatchObject({ ok: true, batch: { id: 'later' } });
  });

  it('only batches inside the window or expired: refused with NO_SELLABLE_BATCH', () => {
    expect(
      shortfallVerdict({
        schedule: 'NONE',
        today,
        isSellable: sellable(3),
        candidates: [b('inwindow', '2027-02-28', 5), b('expired', '2026-11-30', 5)],
      }),
    ).toEqual({ ok: false, reason: 'NO_SELLABLE_BATCH' });
  });

  it("the medicine's own stop months decide: 0 months allows the batch of 2027-01-31, 6 months does not", () => {
    const candidates = [b('jan', '2027-01-31', 0)];
    expect(
      shortfallVerdict({ schedule: 'NONE', today, isSellable: sellable(0), candidates }),
    ).toMatchObject({ ok: true });
    expect(
      shortfallVerdict({ schedule: 'NONE', today, isSellable: sellable(6), candidates }),
    ).toEqual({ ok: false, reason: 'NO_SELLABLE_BATCH' });
  });

  it('a batch that expires today is still usable; one that expired yesterday is not', () => {
    expect(
      shortfallVerdict({
        schedule: 'NONE',
        today,
        isSellable: sellable(0),
        candidates: [b('x', '2026-12-10', 0)],
      }),
    ).toMatchObject({ ok: true });
    expect(
      shortfallVerdict({
        schedule: 'NONE',
        today,
        isSellable: sellable(),
        candidates: [b('x', '2026-12-09', 0)],
      }),
    ).toEqual({ ok: false, reason: 'NO_SELLABLE_BATCH' });
  });

  it('ties go to the older batch', () => {
    const v = shortfallVerdict({
      schedule: 'NONE',
      today,
      isSellable: sellable(),
      candidates: [b('newer', '2027-09-30', 0, 5), b('older', '2027-09-30', 0, 2)],
    });
    expect(v).toMatchObject({ ok: true, batch: { id: 'older' } });
  });

  it('Schedule H1 and X are refused, even with a usable batch', () => {
    for (const schedule of ['H1', 'NARCOTIC']) {
      expect(
        shortfallVerdict({
          schedule,
          today,
          isSellable: sellable(),
          candidates: [b('x', '2028-01-31', 50)],
        }),
      ).toEqual({ ok: false, reason: 'RESTRICTED_SCHEDULE' });
    }
    // Schedule H (the ordinary prescription medicines) may go short
    expect(
      shortfallVerdict({
        schedule: 'H',
        today,
        isSellable: sellable(),
        candidates: [b('x', '2028-01-31', 50)],
      }),
    ).toMatchObject({ ok: true });
  });

  it('no batch at all is refused', () => {
    expect(
      shortfallVerdict({ schedule: 'NONE', today, isSellable: sellable(), candidates: [] }),
    ).toEqual({
      ok: false,
      reason: 'NO_SELLABLE_BATCH',
    });
  });
});

describe('how a receipt offsets a negative batch', () => {
  it('a receipt of 100 over -10 clears it: 10 move, 90 stay on the new batch', () => {
    expect(offsetPlan(100, [b('neg', '2027-03-31', -10)])).toEqual([{ batchId: 'neg', units: 10 }]);
  });

  it('a receipt of 6 over -10 only covers 6: the old batch stays at -4', () => {
    expect(offsetPlan(6, [b('neg', '2027-03-31', -10)])).toEqual([{ batchId: 'neg', units: 6 }]);
  });

  it('several negative batches are filled nearest expiry first, never beyond the receipt', () => {
    const plan = offsetPlan(12, [b('b', '2028-01-31', -5), b('a', '2027-01-31', -10)]);
    expect(plan).toEqual([
      { batchId: 'a', units: 10 },
      { batchId: 'b', units: 2 },
    ]);
  });

  it('nothing negative, or nothing received: no offset', () => {
    expect(offsetPlan(50, [b('ok', '2027-01-31', 3)])).toEqual([]);
    expect(offsetPlan(0, [b('neg', '2027-01-31', -4)])).toEqual([]);
  });
});
