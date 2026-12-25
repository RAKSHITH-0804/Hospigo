import {
  ipdRouteWords,
  refusalWords,
  routeTried,
  silentRouteWords,
} from '@/config/staff-copy/activity-routes';
import { staffCopy } from '@/config/staff-copy';
import { ipdCopy } from '@/config/staff-copy/ipd';
import type { ActivityItem } from '@/lib/activity/types';
import { routeSentence } from '@/lib/activity/wording';

const line = (over: Partial<ActivityItem>): ActivityItem => ({
  id: 'a',
  at: '2026-12-24T10:00:00.000Z',
  actorName: 'Meera Nair',
  actorRole: 'ADMIN',
  module: 'IPD',
  action: 'POST /ipd/admissions/:id/cancel',
  actionType: 'DELETE',
  result: 'FAILURE',
  statusCode: 409,
  entityType: 'ipd/admissions/cancel',
  ...over,
});

describe('a log line known by its route, in words', () => {
  it('says what was tried and why it was refused', () => {
    expect(routeSentence(line({ errorCode: 'IPD_CONFLICT', reason: 'HAS_DEPOSIT' }))).toBe(
      'Tried to cancel an admission. Refused: a deposit is held.',
    );
    expect(
      routeSentence(
        line({ statusCode: 400, errorCode: 'IPD_INVALID', reason: 'REQUIRED', field: 'reason' }),
      ),
    ).toBe('Tried to cancel an admission. Refused: the reason was left empty.');
    expect(routeSentence(line({ statusCode: 404, errorCode: 'IPD_NOT_FOUND' }))).toBe(
      'Tried to cancel an admission. Refused: the record was not found.',
    );
  });

  it('says no permission, or a module switched off, for a 403, on either kind of line', () => {
    expect(routeSentence(line({ statusCode: 403 }))).toBe(
      'Tried to cancel an admission. Refused: no permission.',
    );
    expect(
      routeSentence(
        line({
          action: 'ACCESS_REFUSED',
          route: 'POST /ipd/admissions/:id/charges',
          statusCode: 403,
          errorCode: 'MODULE_OFF',
        }),
      ),
    ).toBe('Tried to add a charge. Refused: this module is switched off for the branch.');
    // a refused page, and an old line that kept no route
    expect(
      routeSentence(
        line({ action: 'ACCESS_REFUSED', route: 'GET /ipd/admissions/:id', statusCode: 403 }),
      ),
    ).toBe('Tried to open a patient file. Refused: no permission.');
    expect(routeSentence(line({ action: 'ACCESS_REFUSED', statusCode: 403 }))).toBeNull();
  });

  it('gives the real reason of a 403 that has one', () => {
    expect(
      routeSentence(
        line({
          action: 'POST /opd/leave-requests/:id/approve',
          module: 'OPD',
          statusCode: 403,
          errorCode: 'SELF_APPROVAL_FORBIDDEN',
        }),
      ),
    ).toBe(
      'Tried to approve a leave request. Refused: the person who asked cannot also approve it.',
    );
    expect(
      routeSentence(
        line({
          action: 'POST /pharmacy/sales/:id/returns',
          statusCode: 403,
          errorCode: 'FORBIDDEN',
          reason: 'RETURN_NEEDS_APPROVAL',
        }),
      ),
    ).toBe('Tried to take back goods from a bill. Refused: this return needs an approval.');
  });

  it('never says a refused view or print happened', () => {
    expect(
      routeSentence(
        line({
          action: 'IPD_ADMISSION_SLIP_PRINT',
          actionType: 'PRINT',
          route: 'GET /ipd/admissions/:id/slip',
          statusCode: 404,
          errorCode: 'IPD_NOT_FOUND',
        }),
      ),
    ).toBe('Tried to print an admission slip. Refused: the record was not found.');
    expect(
      routeSentence(
        line({
          action: 'BILL_PRINT',
          module: 'PHARMACY',
          actionType: 'PRINT',
          route: 'GET /pharmacy/sales/:id/print',
          statusCode: 404,
        }),
      ),
    ).toBe('Tried to print from Pharmacy. Refused: the record was not found.');
  });

  it('uses words true in any module for a code several modules share', () => {
    expect(
      routeSentence(
        line({ action: 'POST /opd/leave-requests/:id/reject', reason: 'ALREADY_DECIDED' }),
      ),
    ).toBe('Tried to decline a leave request. Refused: it had already been decided.');
  });

  it('says it by the status for a line written before the reason was kept', () => {
    expect(routeSentence(line({}))).toBe(
      'Tried to cancel an admission. Refused: it clashed with what was already saved.',
    );
    expect(routeSentence(line({ statusCode: 500 }))).toBe(
      'Tried to cancel an admission. It failed: something went wrong.',
    );
  });

  it('spells out the code of another module, and lets a vague code give way to the status', () => {
    const sale = { action: 'POST /pharmacy/sales', module: 'PHARMACY' };
    expect(routeSentence(line({ ...sale, errorCode: 'INSUFFICIENT_STOCK' }))).toBe(
      'Tried to make a pharmacy bill. Refused: insufficient stock.',
    );
    expect(routeSentence(line({ ...sale, statusCode: 400, errorCode: 'PHARMACY_INVALID' }))).toBe(
      'Tried to make a pharmacy bill. Refused: something entered was not accepted.',
    );
  });

  it('never says a repeated payment or bill happened again', () => {
    for (const action of ['POST /pharmacy/dues/settle', 'POST /pharmacy/sales']) {
      const text = routeSentence(line({ action, result: 'SUCCESS', statusCode: 200 }))!;
      expect(text).toMatch(/^Asked to .*: nothing changed\.$/);
    }
  });

  it('says what a successful line did; inpatient ones only happen when nothing changed', () => {
    expect(
      routeSentence(line({ action: 'POST /ipd/tally/sign', result: 'SUCCESS', statusCode: 200 })),
    ).toBe('Signed again: everything was already signed.');
    expect(
      routeSentence(
        line({ action: 'POST /pharmacy/sales/quote', result: 'SUCCESS', statusCode: 200 }),
      ),
    ).toBe('Worked out a bill.');
  });

  it('never shows a route, even one with no words yet', () => {
    const text = routeSentence(
      line({ action: 'POST /ipd/admissions/:id/something-new', statusCode: 409 }),
    )!;
    expect(text).toBe(
      'Tried to make a change in Inpatients. Refused: it clashed with what was already saved.',
    );
    expect(text).not.toContain('/');
    expect(routeSentence(line({ action: 'IPD_ADMISSION_CANCEL' }))).toBeNull();
  });

  it('has words for every inpatient refusal a screen has words for', () => {
    const known = Object.keys({ ...ipdCopy.errors.reasons, ...ipdCopy.errors.conflicts });
    expect(known.filter((code) => !(code in refusalWords))).toEqual([]);
  });

  it('says why the counter did not bill a test already charged to the admission', () => {
    expect(refusalWords.ORDERED_ON_ADMISSION).toBe('it is already charged to the admission');
  });

  it('says a refused staff change in words', () => {
    expect(
      routeSentence(
        line({ action: 'PUT /staff/:id', statusCode: 409, reason: 'SUPER_ADMIN_PROTECTED' }),
      ),
    ).toBe(
      'Tried to change a staff member. Refused: only the Super Admin may change a Super Admin.',
    );
  });

  it('has words for every staff and role refusal', () => {
    const reasons = [
      ...Object.keys(staffCopy.staffAdmin.errors.conflicts),
      'NOT_ALLOWED',
      'DUPLICATE',
      'INVALID',
      'UNKNOWN',
      'SAME',
      'MISMATCH',
    ];
    expect(reasons.filter((code) => !(code in refusalWords))).toEqual([]);
  });

  it('keeps amounts and names out of every sentence', () => {
    const all = [
      ...Object.values(staffCopy.activity.routes).flat(),
      ...Object.values(routeTried),
      ...Object.values(silentRouteWords).flat(),
      ...Object.values(refusalWords),
      ...Object.values(ipdRouteWords).flat(),
    ].join(' ');
    expect(all).not.toMatch(/₹|\{(amount|name|price)\}/);
  });
});
