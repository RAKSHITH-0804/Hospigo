export type ModuleNavConfig = {
  label: string;
  href: string;
  /** Optional icon key for future use (not rendered yet). */
  icon: string;
  /**
   * The prefix of the permission codes that belong to the module. An entry shows only when the
   * module is on for the branch AND the person holds at least one code with this prefix.
   * Leave it out ONLY for a module that has no permission codes in the catalog yet (a placeholder
   * page): such an entry follows the module switch alone. A test fails when a module that
   * declares no prefix gains codes, so the first code of a module forces its prefix to be set.
   */
  permissionPrefix?: string;
  /** Codes with the prefix that do NOT open the module's section (for example a check used from another module). */
  permissionIgnore?: readonly string[];
};
