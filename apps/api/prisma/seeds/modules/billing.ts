/** Part of the reference catalog (see ./index.ts). One file per module, so two developers never edit the same list. */
// Billing has no permission codes of its own: who may see a part is decided by the right of what is in it.
export const modules = [{ code: 'BILLING', name: 'Billing' }] as const;
