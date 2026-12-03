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
});
