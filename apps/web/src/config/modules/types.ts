export type ModuleNavConfig = {
  label: string;
  href: string;
  /** Optional icon key for future use (not rendered yet). */
  icon: string;
  /** When set, the entry shows only for people holding at least one permission with this prefix. */
  permissionPrefix?: string;
};
