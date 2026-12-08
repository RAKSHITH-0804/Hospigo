/**
 * @jest-environment node
 */
import { ROLE_TEMPLATES } from '../../../api/src/modules/staff/staff.config';
import { allowedPharmacyTabs, pharmacyNavFor } from './pharmacy-nav';

const template = (key: string): readonly string[] =>
  ROLE_TEMPLATES.find((t) => t.key === key)!.permissions;
const keys = (permissions: readonly string[]) =>
  pharmacyNavFor(permissions).flatMap((g) => g.items.map((i) => i.key));
const groups = (permissions: readonly string[]) => pharmacyNavFor(permissions).map((g) => g.group);

describe('the Pharmacy sub-menu shows only what the role may open', () => {
  it('a Pharmacist sees the daily-work items, as in the approved design', () => {
    expect(keys(template('PHARMACIST'))).toEqual([
      'dashboard',
      'inbox',
      'newSale',
      'bills',
      'stock',
      'transfers',
      'changes',
      'medicines',
      'suppliers',
      'customers',
      'dues',
    ]);
    expect(groups(template('PHARMACIST'))).toEqual(['main', 'sell', 'stock', 'lists', 'money']);
  });

  it('a Pharmacy Admin sees everything, grouped Sell, Stock, Lists, Money, Reports', () => {
    expect(keys(template('PHARMACY_ADMIN'))).toEqual([
      'dashboard',
      'inbox',
      'newSale',
      'bills',
      'returns',
      'stock',
      'opening',
      'orders',
      'transfers',
      'changes',
      'department',
      'medicines',
      'suppliers',
      'customers',
      'offers',
      'dues',
      'reports',
    ]);
    expect(groups(template('PHARMACY_ADMIN'))).toEqual([
      'main',
      'sell',
      'stock',
      'lists',
      'money',
      'reports',
    ]);
  });

  it('a Doctor, a Nurse and a Receptionist have no Pharmacy menu at all', () => {
    for (const key of ['DOCTOR', 'NURSE', 'RECEPTIONIST']) {
      // the doctor's stock-quantity permission opens no Pharmacy section
      expect(keys(template(key))).toEqual([]);
    }
  });

  it('every item opens an address that keeps working: the home, the counter or a ?tab= of the same page', () => {
    for (const item of pharmacyNavFor(template('PHARMACY_ADMIN')).flatMap((g) => g.items)) {
      expect(
        item.href === '/app/pharmacy' ||
          item.href === '/app/pharmacy/counter' ||
          item.href === `/app/pharmacy?tab=${item.tab}`,
      ).toBe(true);
    }
  });

  it('the first list a person may open is the default of the page', () => {
    expect(allowedPharmacyTabs(template('PHARMACIST'))[0]).toBe('inbox');
    expect(allowedPharmacyTabs(['pharmacy.masters.read'])[0]).toBe('medicines');
    expect(allowedPharmacyTabs([])).toEqual([]);
  });
});
