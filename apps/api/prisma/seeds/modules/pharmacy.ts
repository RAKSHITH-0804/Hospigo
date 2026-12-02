/** Part of the reference catalog (see ./index.ts). One file per module, so two developers never edit the same list. */
// Add the permission codes of the Pharmacy module here (and nowhere else).
export const modules = [{ code: 'PHARMACY', name: 'Pharmacy' }] as const;

export const permissions: readonly { code: string; description: string }[] = [];
