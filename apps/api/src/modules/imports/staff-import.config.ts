/**
 * What an Indigo (HQ) staff upload may give. One place for the rules.
 *
 * Indigo enables the modules; the hospital's Super Admin decides what each person can do. So an upload may only give
 * the ordinary staff roles below. Any other role is refused: Super Admin, Admin, every other role the hospital made
 * itself, and any role that holds a power beyond its starting set.
 */

/** The ordinary staff roles an upload may give: keys of the ready-made roles in `ROLE_TEMPLATES` (staff.config.ts). */
export const STAFF_IMPORT_ALLOWED_ROLE_KEYS: readonly string[] = [
  'RECEPTIONIST',
  'NURSE',
  'DOCTOR',
  'PHARMACIST',
  'RADIOLOGIST',
  'RADIOLOGY_TECHNICIAN',
  'RADIOLOGY_COUNTER',
];

/**
 * Refused whatever else is true (kept from the first version): the Super Admin and the Admin, the hidden Indigo roles,
 * and any role that can create people or roles.
 */
export const STAFF_IMPORT_REFUSED_ROLE_CODES: readonly string[] = [
  'SUPER_ADMIN',
  'BRANCH_ADMIN',
  'TENANT_ADMIN',
  'INDIGO_EMPLOYEE',
];
export const STAFF_IMPORT_REFUSED_PERMISSIONS: readonly string[] = ['user.write', 'role.write'];

/** Passwords are hashed inside the one transaction of the post: a short list keeps it short. */
export const STAFF_IMPORT_MAX_ROWS = 200;

/** Lines added to the "How to fill" sheet of the staff template (plain words). */
export const STAFF_IMPORT_HELP_LINES = {
  rolesIntro: 'Roles an upload can give (the hospital must already have the role under this name):',
  refused:
    "Any other role, including Super Admin, Admin and every role the hospital made itself, cannot be given by an HQ upload. Ask the hospital's Super Admin to create that user.",
} as const;
