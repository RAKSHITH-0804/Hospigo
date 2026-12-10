import { customText, hasFormField, initialsOf, overviewFieldId } from './overview';
import type { CustomFieldValue, FormConfigField } from './types';

const field = (code: string, key?: string): FormConfigField => ({
  code: key ? undefined : code,
  key,
  label: code,
  dataType: 'TEXT',
  required: false,
  sortOrder: 0,
});

describe('overviewFieldId', () => {
  it('treats cf_referred_by and referred_by as one field, and relation as relation_type', () => {
    expect(overviewFieldId('cf_referred_by')).toBe('referred_by');
    expect(overviewFieldId('referred_by')).toBe('referred_by');
    expect(overviewFieldId('cf_relation')).toBe('relation_type');
    expect(overviewFieldId('relation_type')).toBe('relation_type');
    expect(overviewFieldId(null)).toBe('');
  });
});

describe('customText', () => {
  const values: CustomFieldValue[] = [
    { code: 'cf_category', optionId: 'o1', optionLabel: 'Senior citizen' },
    { code: 'staff_number', valueText: ' S-204 ' },
    { code: 'organisation', valueText: '   ' },
  ];
  it('finds a value by the known id, whichever code the hospital uses', () => {
    expect(customText(values, 'category')).toBe('Senior citizen');
    expect(customText(values, 'staff_number')).toBe('S-204');
  });
  it('gives an empty text for a missing, blank or unset value', () => {
    expect(customText(values, 'organisation')).toBe('');
    expect(customText(values, 'consultant')).toBe('');
    expect(customText(undefined, 'category')).toBe('');
  });
});

describe('hasFormField', () => {
  it('is true for an enabled custom field under either code, false for a field the hospital does not have', () => {
    const fields = [field('cf_staff_number'), field('category'), field('name', 'name')];
    expect(hasFormField(fields, 'staff_number')).toBe(true);
    expect(hasFormField(fields, 'category')).toBe(true);
    expect(hasFormField(fields, 'consultant')).toBe(false);
    // a built-in field is never mistaken for a custom one
    expect(hasFormField(fields, 'name')).toBe(false);
  });
});

describe('initialsOf', () => {
  it('uses the first letters of the first two words in capitals', () => {
    expect(initialsOf('Vasanthi Bhat')).toBe('VB');
    expect(initialsOf('  anitha  gowda  rao ')).toBe('AG');
    expect(initialsOf('Ravi')).toBe('R');
    expect(initialsOf('Dr. Suresh Naik')).toBe('DS');
    expect(initialsOf('')).toBe('?');
    expect(initialsOf('123')).toBe('?');
  });
});
