import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REFERENCE_FIELD_SET, REGISTRATION_FORM_FIELD_SET } from './patient-reference-fields';

const migration = readFileSync(
  path.join(
    __dirname,
    '../../../prisma/migrations/20261210120000_patient_registration_fields/migration.sql',
  ),
  'utf8',
);

describe('the registration form field set', () => {
  it('is Title, Relation, Relative name, Consultant, Referred by, Category, Organisation, Staff number, in that order', () => {
    expect(REGISTRATION_FORM_FIELD_SET.map((f) => f.label)).toEqual([
      'Title',
      'Relation',
      'Relative name',
      'Consultant',
      'Referred by',
      'Category',
      'Organisation',
      'Staff number',
    ]);
  });

  it('uses the codes the form and the patient label already read', () => {
    const codes = REGISTRATION_FORM_FIELD_SET.map((f) => f.code);
    expect(codes).toContain('relation_type');
    expect(codes).toContain('relative_name');
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('has the option lists of the design', () => {
    const options = (code: string) =>
      REGISTRATION_FORM_FIELD_SET.find((f) => f.code === code)?.options;
    expect(options('title')).toEqual(['Mr.', 'Mrs.', 'Ms.', 'Master', 'Baby', 'Dr.']);
    expect(options('relation_type')).toEqual(['S/o', 'D/o', 'W/o', 'H/o', 'F/o', 'M/o', 'Other']);
    expect(options('category')).toEqual(['General', 'Staff', 'Senior citizen', 'Insured']);
  });

  it('the Title sits in the Patient block, the others in the next-of-kin and reference block; only the relation and the relative name are "the relative" of the patient label', () => {
    const section = (code: string) =>
      REGISTRATION_FORM_FIELD_SET.find((f) => f.code === code)?.section;
    expect(section('title')).toBe('PERSONAL');
    // the patient label prints every field of the RELATIVE section as "the relative"
    expect(
      REGISTRATION_FORM_FIELD_SET.filter((f) => f.section === 'RELATIVE').map((f) => f.code),
    ).toEqual(['relation_type', 'relative_name']);
    for (const code of ['consultant', 'referred_by', 'category', 'organisation', 'staff_number']) {
      expect(section(code)).toBe('OTHER');
    }
  });

  it('every field is a plain optional field: no Fax, no Validity date', () => {
    const labels = REGISTRATION_FORM_FIELD_SET.map((f) => f.label.toLowerCase());
    expect(labels).not.toContain('fax');
    expect(labels).not.toContain('validity date');
    // the one-click reference set keeps its four fields
    expect(REFERENCE_FIELD_SET.map((f) => f.label)).toEqual([
      'Referred by',
      'Category',
      'Organisation',
      'Staff number',
    ]);
  });
});

describe('the migration 20261210120000_patient_registration_fields', () => {
  it('adds exactly the fields, sections and options of the set, as optional and switched on', () => {
    for (const def of REGISTRATION_FORM_FIELD_SET) {
      expect(migration).toContain(
        `'${def.code}', '${def.label}', '${def.dataType}', '${def.section}'`,
      );
      for (const [index, option] of (def.options ?? []).entries()) {
        expect(migration).toContain(`('${def.code}', '${option}', ${index})`);
      }
    }
    expect(migration).toMatch(/true, false, n\."label"/); // is_enabled = true, is_required = false
  });

  it('never overwrites: a hospital that has the code or the name (any letters) is skipped', () => {
    expect(migration).toContain('NOT EXISTS');
    expect(migration).toMatch(/f\."code" = d\."code" OR lower\(f\."label"\) = lower\(d\."label"\)/);
  });

  it('only adds rows: no table, column, policy or grant change and no edit of existing data', () => {
    expect(migration).not.toMatch(
      /\bALTER TABLE\b|\bCREATE POLICY\b|\bGRANT\b|\bDROP POLICY\b|\bUPDATE\b|\bDELETE\b/,
    );
    expect(migration).not.toMatch(
      /INSERT INTO "(?!patient_custom_fields|patient_custom_field_options|patient_field_settings|_pf_)/,
    );
  });
});
