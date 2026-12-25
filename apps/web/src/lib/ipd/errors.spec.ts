import { staffCopy } from '@/config/staff-copy';
import { ipdErrorMessage } from '@/lib/ipd/errors';

const refusal = (reason: string, maxDays: number) => ({
  ok: false as const,
  status: 400,
  code: 'IPD_INVALID',
  reason,
  maxDays,
});

describe('the words for a date that is too far back', () => {
  it("say the hospital's own number of days", () => {
    for (const reason of ['DATE_TOO_OLD', 'CORRECTION_TOO_EARLY']) {
      const line = ipdErrorMessage(refusal(reason, 5));
      expect(line).toBe(staffCopy.ipd.errors.reasons[reason]!.replace('{maxDays}', '5'));
      expect(line).toContain('more than 5 days');
    }
  });
});
