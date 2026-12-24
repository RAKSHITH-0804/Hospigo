/** Part of the reference catalog (see ./index.ts). One file per module, so two developers never edit the same list. */
// Platform modules without their own file yet, and the permissions every hospital needs.
export const modules = [
  { code: 'IPD', name: 'Inpatient' },
  { code: 'LAB', name: 'Laboratory' },
] as const;

export const permissions = [
  { code: 'hospital.settings.read', description: 'Read hospital settings' },
  { code: 'hospital.settings.write', description: 'Write hospital settings' },
  { code: 'branch.read', description: 'Read branches' },
  { code: 'branch.write', description: 'Write branches' },
  { code: 'user.read', description: 'Read users' },
  { code: 'user.write', description: 'Write users' },
  { code: 'role.read', description: 'Read roles' },
  { code: 'role.write', description: 'Write roles' },
  { code: 'module.read', description: 'Read module subscriptions' },
  {
    code: 'audit.read',
    description:
      'Read the hospital activity log (Super Admin: the whole hospital; Admin: the branches in scope)',
  },
  { code: 'patients.registry.read', description: 'Read patient registry' },
  { code: 'patients.registry.write', description: 'Write patient registry' },
  {
    code: 'patients.history.view_all',
    description:
      'Read any patient of the hospital with the full history (read-only; views are logged)',
  },
  {
    code: 'print.templates.choose',
    description:
      'Choose a print template or a logo from the Indigo library for this hospital or branch',
  },
  {
    code: 'print.templates.manage',
    description: 'Make and change print templates and logos (HQ only; never a hospital role)',
  },
] as const;
