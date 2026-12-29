/** Words only the Administration screens use: the headings of their tables and panels. */
export const adminTableCopy = {
  staff: {
    directory: 'Staff directory',
    person: 'Staff',
    contact: 'Contact',
    status: 'Status',
    action: 'Action',
  },
  roles: {
    templates: 'Role templates',
    role: 'Role',
    type: 'Type',
    custom: 'Custom',
    powers: 'Powers',
    holders: 'Holders',
    action: 'Action',
    heldCannotDeactivate:
      'To deactivate a role that people hold, first take it off those people (Settings, Staff).',
  },
} as const;
