import { patientFormFieldId } from '@/config/patients';
import type { CustomFieldValue, FormConfigField } from './types';

/**
 * The patient page Overview reads a few well-known fields of the hospital's registration form (title, relation,
 * referred by ...). They are ordinary custom fields: a hospital that does not have one simply has no such row. The
 * code `cf_referred_by` (added with one click in Settings) and `referred_by` (added by the migration) are the same
 * field, and `relation` is the same as `relation_type`.
 */
export const OVERVIEW_FIELD = {
  title: 'title',
  relation: 'relation_type',
  relativeName: 'relative_name',
  consultant: 'consultant',
  referredBy: 'referred_by',
  category: 'category',
  organisation: 'organisation',
  staffNumber: 'staff_number',
} as const;

const ALIASES: Record<string, string> = { relation: 'relation_type' };

/** The id a custom field is known by here: no `cf_` prefix, and the alias of the relation. */
export function overviewFieldId(code: string | null | undefined): string {
  const id = patientFormFieldId({ code });
  return ALIASES[id] ?? id;
}

/** Every id the Overview shows in its own cards (so the "Additional fields" card keeps only the rest). */
export const OVERVIEW_KNOWN_IDS: ReadonlySet<string> = new Set(Object.values(OVERVIEW_FIELD));

function textOf(value: CustomFieldValue): string {
  const raw = value.optionLabel ?? value.valueText ?? value.valueDate ?? value.valueNumber;
  return raw === null || raw === undefined ? '' : String(raw).trim();
}

/** The saved text of one known field (empty when the patient has no value). */
export function customText(values: readonly CustomFieldValue[] | undefined, id: string): string {
  const match = (values ?? []).find((v) => overviewFieldId(v.code) === id);
  return match ? textOf(match) : '';
}

/** Does the hospital's registration form have this field switched on? (form-config lists enabled fields only.) */
export function hasFormField(fields: readonly FormConfigField[], id: string): boolean {
  return fields.some((f) => !f.key && overviewFieldId(f.code) === id);
}

/** Initials for the avatar: the first letters of the first two words, in capitals ("Vasanthi Bhat" gives VB). */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w));
  const letters = words
    .slice(0, 2)
    .map((w) => (w.match(/\p{L}/u)?.[0] ?? '').toLocaleUpperCase('en-IN'));
  return letters.join('') || '?';
}
