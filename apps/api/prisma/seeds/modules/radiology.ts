/** Part of the reference catalog (see ./index.ts). One file per module, so two developers never edit the same list. */
// Add the permission codes of the Radiology module here (and nowhere else).
export const modules = [{ code: 'RADIOLOGY', name: 'Radiology' }] as const;

export const permissions: readonly { code: string; description: string }[] = [];
