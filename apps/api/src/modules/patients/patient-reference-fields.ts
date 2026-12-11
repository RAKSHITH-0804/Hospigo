/**
 * Step 8c: the ready-made set of "reference" fields a hospital usually wants on the registration
 * form (who referred the patient, the patient's category, the organisation, the staff number). They
 * are ordinary custom fields (Step 7b): the Admin adds the set in one click, can rename, move, make
 * required or switch off each of them afterwards, and answers are never deleted. Nothing here
 * overwrites a field that exists: a field whose name is already used is left as it is.
 */

export type ReferenceFieldDefinition = {
  label: string;
  dataType: 'TEXT' | 'DROPDOWN';
  section: 'OTHER';
  options?: readonly string[];
};

/** A ready-made custom field of the registration form (fixed code, any section). */
export type RegistrationFieldDefinition = {
  code: string;
  label: string;
  dataType: 'TEXT' | 'DROPDOWN';
  section: 'PERSONAL' | 'RELATIVE' | 'OTHER';
  options?: readonly string[];
};

export const REFERENCE_FIELD_SET: readonly ReferenceFieldDefinition[] = [
  { label: 'Referred by', dataType: 'TEXT', section: 'OTHER' },
  {
    label: 'Category',
    dataType: 'DROPDOWN',
    section: 'OTHER',
    options: ['General', 'Staff', 'Insurance', 'Senior citizen'],
  },
  { label: 'Organisation', dataType: 'TEXT', section: 'OTHER' },
  { label: 'Staff number', dataType: 'TEXT', section: 'OTHER' },
];

/** The longest code of a custom field (`cf_` + a slug). */
export const CUSTOM_FIELD_CODE_MAX = 40;

/** `cf_` plus the label in lower case letters, digits and underscores. */
export function codeFromLabel(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `cf_${slug || 'field'}`.slice(0, CUSTOM_FIELD_CODE_MAX - 4);
}

/**
 * The optional fields of the registration form (manager's design, 10 Dec 2026): Title, then Relation,
 * Relative name, Consultant, Referred by, Category, Organisation and Staff number. They are ordinary custom
 * fields (the same mechanism as the reference set above), optional, switched on, in this order. The codes are the
 * ones the registration form and the printed patient label already read (`relation_type`, `relative_name`). The
 * migration `20261210120000_patient_registration_fields` adds the same set to every existing hospital that does not
 * have a field with the same code or the same name (any letters); keep the two lists in step.
 */
export const REGISTRATION_FORM_FIELD_SET: readonly RegistrationFieldDefinition[] = [
  {
    code: 'title',
    label: 'Title',
    dataType: 'DROPDOWN',
    section: 'PERSONAL',
    options: ['Mr.', 'Mrs.', 'Ms.', 'Master', 'Baby', 'Dr.'],
  },
  {
    code: 'relation_type',
    label: 'Relation',
    dataType: 'DROPDOWN',
    section: 'RELATIVE',
    options: ['S/o', 'D/o', 'W/o', 'H/o', 'F/o', 'M/o', 'Other'],
  },
  { code: 'relative_name', label: 'Relative name', dataType: 'TEXT', section: 'RELATIVE' },
  // Consultant is NOT in the relative section: the patient label prints every field of that section as "the relative"
  { code: 'consultant', label: 'Consultant', dataType: 'TEXT', section: 'OTHER' },
  { code: 'referred_by', label: 'Referred by', dataType: 'TEXT', section: 'OTHER' },
  {
    code: 'category',
    label: 'Category',
    dataType: 'DROPDOWN',
    section: 'OTHER',
    options: ['General', 'Staff', 'Senior citizen', 'Insured'],
  },
  { code: 'organisation', label: 'Organisation', dataType: 'TEXT', section: 'OTHER' },
  { code: 'staff_number', label: 'Staff number', dataType: 'TEXT', section: 'OTHER' },
];
