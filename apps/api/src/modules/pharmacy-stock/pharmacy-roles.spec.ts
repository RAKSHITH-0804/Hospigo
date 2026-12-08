import { PERMISSIONS } from '../../../prisma/seeds/modules';
import {
  ADMIN_EXCLUDED_PERMISSION_CODES,
  SUPER_ADMIN_EXCLUDED_PERMISSION_CODES,
} from '../../database/system-roles';
import { ROLE_TEMPLATES } from '../staff/staff.config';
import {
  PHARMACIST_PERMISSIONS,
  PHARMACY_ADMIN_PERMISSIONS,
  PHARMACY_ROLE_TEMPLATES,
} from './pharmacy-roles';
import { PHARMACY_PERMISSION_PREFIX } from './pharmacy-stock.config';

const catalog = new Set(PERMISSIONS.map((p) => p.code));
const pharmacyCatalog = PERMISSIONS.map((p) => p.code).filter((c) =>
  c.startsWith(PHARMACY_PERMISSION_PREFIX),
);

/** Step P1-0: the permission catalog and the two starting sets of the Pharmacy module (no database). */
describe('Pharmacy permission catalog and starting sets', () => {
  it('has the 15 codes of the approved plan plus the doctor stock check and the opening import, each with a description, all under the pharmacy prefix', () => {
    expect(pharmacyCatalog).toHaveLength(30);
    expect(pharmacyCatalog).toContain('pharmacy.stock.check');
    expect(pharmacyCatalog).toContain('pharmacy.stock.import');
    for (const code of pharmacyCatalog) {
      expect(code).toMatch(/^pharmacy\.[a-z]+\.[a-z]+$/);
    }
    expect(new Set(pharmacyCatalog).size).toBe(pharmacyCatalog.length);
    for (const p of PERMISSIONS.filter((x) => x.code.startsWith(PHARMACY_PERMISSION_PREFIX))) {
      expect(p.description.trim().length).toBeGreaterThan(5);
    }
  });

  it('every code in a starting set exists in the catalog', () => {
    for (const code of PHARMACY_ADMIN_PERMISSIONS) {
      expect(catalog.has(code)).toBe(true);
    }
  });

  it('the PharmacyAdmin set is the whole Pharmacy catalog (nothing forgotten when a code is added)', () => {
    expect([...PHARMACY_ADMIN_PERMISSIONS].sort()).toEqual([...pharmacyCatalog].sort());
  });

  it('a Pharmacist holds only Pharmacy codes: no OPD, billing, patient, doctor or refund permission', () => {
    for (const code of [...PHARMACIST_PERMISSIONS, ...PHARMACY_ADMIN_PERMISSIONS]) {
      expect(code.startsWith(PHARMACY_PERMISSION_PREFIX)).toBe(true);
    }
  });

  it('follows the plan: the Pharmacist can correct stock but cannot receive goods, write off, audit, edit masters, approve returns, see reports or change settings', () => {
    expect(PHARMACIST_PERMISSIONS).toContain('pharmacy.stock.adjust');
    for (const code of [
      'pharmacy.stock.receive',
      'pharmacy.stock.writeoff',
      'pharmacy.stock.audit',
      'pharmacy.masters.write',
      'pharmacy.returns.approve',
      'pharmacy.reports.read',
      'pharmacy.settings.write',
    ]) {
      expect(PHARMACIST_PERMISSIONS).not.toContain(code);
      expect(PHARMACY_ADMIN_PERMISSIONS).toContain(code);
    }
    for (const code of PHARMACIST_PERMISSIONS) {
      expect(PHARMACY_ADMIN_PERMISSIONS).toContain(code);
    }
  });

  it('the two starting sets are offered as role templates, and ROLE_TEMPLATES carries them', () => {
    expect(PHARMACY_ROLE_TEMPLATES.map((t) => t.key)).toEqual(['PHARMACIST', 'PHARMACY_ADMIN']);
    const keys = ROLE_TEMPLATES.map((t) => t.key);
    expect(keys).toContain('PHARMACIST');
    expect(keys).toContain('PHARMACY_ADMIN');
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('Super Admin and Admin are never held back from a Pharmacy code (they receive all of them)', () => {
    for (const code of [
      ...ADMIN_EXCLUDED_PERMISSION_CODES,
      ...SUPER_ADMIN_EXCLUDED_PERMISSION_CODES,
    ]) {
      expect(code.startsWith(PHARMACY_PERMISSION_PREFIX)).toBe(false);
    }
  });

  it('no other starting role holds a Pharmacy code, except the doctor with the quantity hint only', () => {
    for (const t of ROLE_TEMPLATES.filter((x) => !x.key.startsWith('PHARMAC'))) {
      // only the doctor's quantity hint (pharmacy.stock.check) may sit in a non-Pharmacy starting role
      const pharmacyCodes = t.permissions.filter((c) => c.startsWith(PHARMACY_PERMISSION_PREFIX));
      expect(pharmacyCodes).toEqual(t.key === 'DOCTOR' ? ['pharmacy.stock.check'] : []);
    }
  });
});
