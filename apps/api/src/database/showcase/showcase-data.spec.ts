/**
 * @jest-environment node
 */
import {
  MedicineRuleError,
  parseMedicineCreate,
} from '../../modules/pharmacy-stock/pharmacy-medicines.rules';
import { parseSupplierCreate } from '../../modules/pharmacy-stock/pharmacy-suppliers.rules';
import { RADIOLOGY_ROLE_TEMPLATES } from '../../modules/radiology-core/radiology-roles';
import { PHARMACY_ROLE_TEMPLATES } from '../../modules/pharmacy-stock/pharmacy-roles';
import {
  MEDICINES,
  PINNED_CODES,
  PINNED_PRESCRIPTION,
  REGIMENS,
  SHOWCASE_HOSPITALS,
  WITHOUT_GST,
} from './showcase-data';
import { prescribedUnits } from '../../modules/pharmacy-prescriptions/pharmacy-prescribed-units';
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

  it('Radiology is on at Nandavana with named people from the Radiology role templates, and nowhere else', () => {
    expect(nandavana.moduleCodes).toContain('RADIOLOGY');
    expect(nandavana.radiologyPeople.map((p) => p.role).sort()).toEqual([
      'RADIOLOGIST',
      'RADIOLOGY_ADMIN',
      'RADIOLOGY_COUNTER',
      'RADIOLOGY_TECHNICIAN',
    ]);
    const templateKeys = RADIOLOGY_ROLE_TEMPLATES.map((t) => t.key);
    for (const person of nandavana.radiologyPeople) {
      expect(templateKeys).toContain(person.role);
    }
    for (const hospital of SHOWCASE_HOSPITALS) {
      if (!hospital.moduleCodes.includes('RADIOLOGY')) {
        expect(hospital.radiologyPeople).toEqual([]);
      }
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

  it('every medicine has a GST rate of 5% or 12%, except exactly three left blank on purpose', () => {
    const blank = MEDICINES.filter((m) => m.gstRateBp === null).map((m) => m.code);
    expect(blank.sort()).toEqual([...WITHOUT_GST].sort());
    expect(blank).toHaveLength(3);
    for (const m of MEDICINES.filter((x) => x.gstRateBp !== null)) {
      expect([500, 1200]).toContain(m.gstRateBp);
    }
    // the three blank ones are not on the prescription that Bill this is tried with
    for (const code of WITHOUT_GST) expect(PINNED_CODES.has(code)).toBe(false);
  });

  it('tablets and capsules can be sold loose; bottles, tubes and inhalers are sold whole', () => {
    for (const m of MEDICINES) {
      expect({ code: m.code, loose: m.canBeSoldLoose }).toEqual({
        code: m.code,
        loose: m.unit === 'TABLET' || m.unit === 'CAPSULE',
      });
    }
  });

  it('a prescription dose fits the form of the medicine (no ml for a tablet)', () => {
    const forms = new Set(MEDICINES.map((m) => m.form));
    for (const form of forms) expect(REGIMENS[form]).toBeTruthy();
    for (const [form, regimen] of Object.entries(REGIMENS)) {
      const joined = regimen.doses.join(' ');
      if (form === 'Tablet') expect(joined).toMatch(/^(1 tablet)+$/);
      if (form === 'Capsule') expect(joined).toMatch(/^(1 capsule)+$/);
      if (form === 'Syrup') expect(joined).toMatch(/ml/);
      if (form === 'Inhaler') expect(joined).toMatch(/puff/);
      if (form !== 'Syrup') expect(joined).not.toMatch(/\bml\b/);
    }
  });

  it('the prescription of Vasanthi Bhat gives 15, 15 and 30 units, and all three can be sold', () => {
    const units = PINNED_PRESCRIPTION.lines.map((l) => prescribedUnits(l));
    expect(units).toEqual([15, 15, 30]);
    for (const l of PINNED_PRESCRIPTION.lines) {
      const m = MEDICINES.find((x) => x.code === l.code)!;
      expect(m.gstRateBp).not.toBeNull();
      expect(m.canBeSoldLoose).toBe(true);
    }
  });
});
