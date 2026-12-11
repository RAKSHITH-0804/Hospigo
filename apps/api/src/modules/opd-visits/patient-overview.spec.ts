import { followUpFreeUntil, PATIENT_OVERVIEW_LIMITS } from './patient-overview';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('followUpFreeUntil (the hospital setting: free for N days after a completed visit)', () => {
  it('is open on the visit day and on the last free day, and gives that last day', () => {
    expect(followUpFreeUntil(day('2026-12-10'), day('2026-12-10'), 14)).toBe('2026-12-24');
    expect(followUpFreeUntil(day('2026-12-10'), day('2026-12-24'), 14)).toBe('2026-12-24');
  });

  it('is closed the day after the last free day', () => {
    expect(followUpFreeUntil(day('2026-12-10'), day('2026-12-25'), 14)).toBeNull();
    expect(followUpFreeUntil(day('2026-01-01'), day('2026-12-10'), 14)).toBeNull();
  });

  it('crosses a month and a year end, and a leap day', () => {
    expect(followUpFreeUntil(day('2026-12-28'), day('2027-01-02'), 14)).toBe('2027-01-11');
    expect(followUpFreeUntil(day('2028-02-20'), day('2028-02-29'), 14)).toBe('2028-03-05');
  });

  it('a window of 0 days is the visit day only; a negative setting is never open', () => {
    expect(followUpFreeUntil(day('2026-12-10'), day('2026-12-10'), 0)).toBe('2026-12-10');
    expect(followUpFreeUntil(day('2026-12-10'), day('2026-12-11'), 0)).toBeNull();
    expect(followUpFreeUntil(day('2026-12-10'), day('2026-12-10'), -1)).toBeNull();
  });

  it('a visit dated after today never opens a window', () => {
    expect(followUpFreeUntil(day('2026-12-11'), day('2026-12-10'), 14)).toBeNull();
  });

  it('the list limits are the design: three visits, three bills, three other patients', () => {
    expect(PATIENT_OVERVIEW_LIMITS).toEqual({ recentVisits: 3, recentBills: 3, samePhone: 3 });
  });
});
