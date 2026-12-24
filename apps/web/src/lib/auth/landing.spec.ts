import { landingPathFor } from './landing';

const ON = ['OPD', 'PHARMACY'];

describe('landingPathFor (first page after sign-in)', () => {
  it('sends staff with ONLY pharmacy permissions to the Pharmacy home', () => {
    expect(landingPathFor(['pharmacy.stock.read', 'pharmacy.dispense.write'], ON)).toBe(
      '/app/pharmacy',
    );
  });

  it('keeps the dashboard for anyone who also holds a non-pharmacy permission', () => {
    expect(landingPathFor(['pharmacy.stock.read', 'opd.visits.read'], ON)).toBe('/app');
  });

  it('keeps the dashboard for staff with no pharmacy permission, and for a person with none at all', () => {
    expect(landingPathFor(['opd.visits.read'], ON)).toBe('/app');
    expect(landingPathFor([], ON)).toBe('/app');
    expect(landingPathFor(undefined, undefined)).toBe('/app');
  });

  it('never lands on Pharmacy when the module is off for the branch', () => {
    expect(landingPathFor(['pharmacy.stock.read'], ['OPD'])).toBe('/app');
    expect(landingPathFor(['pharmacy.stock.read'], undefined)).toBe('/app');
  });

  it('is not fooled by a code that only contains the word pharmacy', () => {
    expect(landingPathFor(['xpharmacy.stock.read'], ON)).toBe('/app');
  });

  it('sends staff with ONLY Radiology permissions to the Radiology home, only when Radiology is on', () => {
    const on = ['OPD', 'RADIOLOGY'];
    // the first working page of their menu, not the overview: a technician starts on the work list
    expect(landingPathFor(['radiology.worklist.read', 'radiology.scan.perform'], on)).toBe(
      '/app/radiology/worklist',
    );
    // a counter person has only the overview
    expect(landingPathFor(['radiology.bills.collect', 'radiology.dashboard.read'], on)).toBe(
      '/app/radiology',
    );
    expect(landingPathFor(['radiology.worklist.read'], ['OPD'])).toBe('/app');
    expect(landingPathFor(['radiology.worklist.read', 'opd.visits.read'], on)).toBe('/app');
  });

  it('a doctor who only reads reports of their own patients, with OPD permissions, keeps the dashboard', () => {
    expect(landingPathFor(['opd.notes.read', 'radiology.report.read'], ['OPD', 'RADIOLOGY'])).toBe(
      '/app',
    );
  });
});
