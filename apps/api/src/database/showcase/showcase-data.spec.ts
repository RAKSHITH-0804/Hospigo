/**
 * @jest-environment node
 */
import {
  MedicineRuleError,
  parseMedicineCreate,
} from '../../modules/pharmacy-stock/pharmacy-medicines.rules';
import { parseSupplierCreate } from '../../modules/pharmacy-stock/pharmacy-suppliers.rules';
import { PHARMACY_ROLE_TEMPLATES } from '../../modules/pharmacy-stock/pharmacy-roles';
import { MEDICINES, SHOWCASE_HOSPITALS } from './showcase-data';
import { SHOWCASE_INDIGO_PEOPLE } from './showcase-library';

const BANNED = /\b(demo|test|dev|mock|seed)\b/i;

/**
 * The development database (npm run dev:reset) holds only realistic, invented Indian-named hospitals:
 * nothing a person sees may say Demo, Test, Dev, Mock or Seed, and every Pharmacy value must pass the very
 * rules the API applies to a person who types it.
 */
describe('showcase data (development database)', () => {
  const nandavana = SHOWCASE_HOSPITALS.find((h) => h.code === 'NANDAVANA')!;

  it('says none of demo, test, dev, mock or seed in anything a person can see', () => {
    const visible = [
      ...SHOWCASE_HOSPITALS.map((h) => ({ ...h, doctors: h.doctors.map((d) => d.name) })),
      ...MEDICINES.map((m) => ({
        name: m.name,
        composition: m.composition,
        form: m.form,
        strength: m.strength,
        manufacturer: m.manufacturer,
      })),
      ...SHOWCASE_INDIGO_PEOPLE,
    ];
    const text = JSON.stringify(visible);
    // the hospital CODE and the login (slug) words are checked as words too
    expect(text.match(BANNED)).toBeNull();
  });

  it('the Indigo people are named people on a reserved domain', () => {
    expect(SHOWCASE_INDIGO_PEOPLE.map((p) => p.email)).toEqual([
      'anil.deshmukh@indigo.example.org',
      'divya.menon@indigo.example.org',
    ]);
    expect(SHOWCASE_INDIGO_PEOPLE.map((p) => p.indigoRole)).toEqual(['OWNER', 'EMPLOYEE']);
  });

  it('Pharmacy is on at Nandavana, with a named Pharmacist and a named PharmacyAdmin from the role templates', () => {
    expect(nandavana.moduleCodes).toEqual(expect.arrayContaining(['OPD', 'PHARMACY']));
    expect(nandavana.pharmacyPeople).toEqual([
      { name: 'Lakshmi Prabhu', role: 'PHARMACIST' },
      { name: 'Mahesh Shetty', role: 'PHARMACY_ADMIN' },
    ]);
    const templateKeys = PHARMACY_ROLE_TEMPLATES.map((t) => t.key);
    for (const person of nandavana.pharmacyPeople) {
      expect(templateKeys).toContain(person.role);
    }
  });

  it('a hospital without Pharmacy has no Pharmacy people and no suppliers; OPD is always on', () => {
    for (const hospital of SHOWCASE_HOSPITALS) {
      expect(hospital.moduleCodes).toContain('OPD');
      if (!hospital.moduleCodes.includes('PHARMACY')) {
        expect(hospital.pharmacyPeople).toEqual([]);
        expect(hospital.suppliers).toEqual([]);
      }
    }
  });

  it('every medicine has the new master fields, and passes the rules the API applies', () => {
    expect(MEDICINES.length).toBeGreaterThanOrEqual(30);
    for (const m of MEDICINES) {
      expect(m).toEqual(
        expect.objectContaining({
          unit: expect.any(String),
          unitsPerPack: expect.any(Number),
          manufacturer: expect.any(String),
          schedule: expect.stringMatching(/^(NONE|H|H1|NARCOTIC)$/),
          reorderLevel: expect.any(Number),
        }),
      );
      try {
        parseMedicineCreate({
          code: m.code,
          name: m.name,
          composition: m.composition,
          form: m.form,
          strength: m.strength,
          unit: m.unit,
          unitsPerPack: m.unitsPerPack,
          manufacturer: m.manufacturer,
          schedule: m.schedule,
          reorderLevel: m.reorderLevel,
        });
      } catch (error) {
        throw new Error(
          `medicine ${m.code} is refused by the API rules: ${error instanceof MedicineRuleError ? `${error.field} ${error.reason}` : String(error)}`,
        );
      }
    }
  });

  it('the suppliers are complete, realistic-looking, unique and pass the rules the API applies', () => {
    expect(nandavana.suppliers.length).toBeGreaterThanOrEqual(4);
    const codes = new Set<string>();
    for (const s of nandavana.suppliers) {
      expect(codes.has(s.code)).toBe(false);
      codes.add(s.code);
      expect(() => parseSupplierCreate({ ...s })).not.toThrow();
      expect(s.gstin).toMatch(/^\d{2}[A-Z]{5}\d{4}[A-Z]\dZ[A-Z0-9]$/);
      expect(s.email).toMatch(/@[a-z-]+\.example\.org$/);
      expect(s.drugLicenceNo.length).toBeGreaterThan(5);
      expect(s.contactPerson.split(' ').length).toBeGreaterThanOrEqual(2);
    }
  });
});
