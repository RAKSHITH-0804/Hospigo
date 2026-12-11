import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  FIXTURE_HOSPITALS,
  FIXTURE_INVESTIGATIONS,
  FIXTURE_LEAVE_REASON,
  FIXTURE_MEDICINE_COUNT,
  FIXTURE_PHARMACY_PEOPLE,
  emailOfPerson,
  fixtureMedicine,
} from '../../prisma/seeds/fixture-catalog';

/**
 * The names of the test fixtures (hospigo_test) and of the data the browser tests create must read like real data:
 * Rakshith's rule is no Demo, Mock, Test, Seed, Sample, North, South or E2E in anything a person can see.
 */
const BANNED = /\b(demo|mock|test|tests|seed|sample|north|south|e2e)\b/i;
const text = (value: string) => ({ value });

function visibleStrings(): string[] {
  const out: string[] = [];
  for (const h of FIXTURE_HOSPITALS) {
    out.push(h.name, h.slug, h.code);
    for (const b of h.branches) out.push(b.name, `${h.slug}-${b.accessSuffix}`);
    const p = h.people;
    for (const name of [
      p.superAdmin,
      p.branchAdmin,
      p.staff,
      p.mustChange,
      ...p.doctors,
      ...p.receptionists,
      ...p.nurses,
    ]) {
      out.push(name, emailOfPerson(name, h.slug));
    }
  }
  out.push(FIXTURE_PHARMACY_PEOPLE.pharmacist, FIXTURE_PHARMACY_PEOPLE.pharmacyAdmin);
  out.push(emailOfPerson(FIXTURE_PHARMACY_PEOPLE.pharmacist, 'lakeshore'));
  out.push(FIXTURE_LEAVE_REASON, ...FIXTURE_INVESTIGATIONS);
  for (let n = 1; n <= FIXTURE_MEDICINE_COUNT; n += 1) {
    const m = fixtureMedicine(n);
    out.push(m.name, m.composition);
  }
  return out;
}

describe('fixture names', () => {
  it('carry none of the banned words', () => {
    const bad = visibleStrings().filter((v) => BANNED.test(v));
    expect(bad).toEqual([]);
  });

  it('are all different where they must be (medicines, investigations, people)', () => {
    const medicines = Array.from(
      { length: FIXTURE_MEDICINE_COUNT },
      (_, i) => fixtureMedicine(i + 1).name,
    );
    expect(new Set(medicines).size).toBe(FIXTURE_MEDICINE_COUNT);
    expect(new Set(FIXTURE_INVESTIGATIONS).size).toBe(FIXTURE_INVESTIGATIONS.length);
    const people = FIXTURE_HOSPITALS.flatMap((h) =>
      [
        h.people.superAdmin,
        h.people.branchAdmin,
        h.people.staff,
        h.people.mustChange,
        ...h.people.doctors,
        ...h.people.receptionists,
        ...h.people.nurses,
      ].map((n) => emailOfPerson(n, h.slug)),
    );
    expect(new Set(people).size).toBe(people.length);
  });

  it('give emails like firstname.lastname@hospital.example.org', () => {
    expect(emailOfPerson('Sunita Deshpande', 'lakeshore')).toBe(
      'sunita.deshpande@lakeshore.example.org',
    );
  });

  it('keep the browser-test name pools free of banned words too', () => {
    const file = readFileSync(path.resolve(__dirname, '../../../../e2e/realistic.ts'), 'utf8');
    const literals = [...file.matchAll(/'([^'\n]+)'/g)].map((m) => text(m[1]!).value);
    const pools = literals.filter(
      (v) => !/^[a-z]$/.test(v) && !/^(xray|usg|f|l|d|m|a|b|c|h|x|u)$/.test(v),
    );
    expect(pools.filter((v) => BANNED.test(v))).toEqual([]);
  });
});
