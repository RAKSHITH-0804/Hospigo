/** Part of the reference catalog (see ./index.ts). One file per module, so two developers never edit the same list. */
// The permission codes of the Pharmacy module live here (and nowhere else).
export const modules = [{ code: 'PHARMACY', name: 'Pharmacy' }] as const;

export const permissions: readonly { code: string; description: string }[] = [
  { code: 'pharmacy.inbox.read', description: 'See the prescription inbox of the pharmacy' },
  { code: 'pharmacy.dispense.write', description: 'Dispense medicines against a prescription' },
  { code: 'pharmacy.sales.write', description: 'Make a counter sale without a prescription' },
  { code: 'pharmacy.customers.read', description: 'See pharmacy customers and their purchases' },
  {
    code: 'pharmacy.prescriptions.print',
    description: 'Print the prescription copy for a patient (for example to buy outside)',
  },
  { code: 'pharmacy.stock.read', description: 'See pharmacy stock, batches and expiry' },
  { code: 'pharmacy.stock.receive', description: 'Receive stock from a supplier' },
  { code: 'pharmacy.stock.adjust', description: 'Correct stock with a written reason' },
  { code: 'pharmacy.stock.writeoff', description: 'Write off damaged or expired stock' },
  { code: 'pharmacy.stock.audit', description: 'Approve a stock audit as an adjustment' },
  {
    code: 'pharmacy.stock.import',
    description: 'Approve (post) or undo an opening stock import',
  },
  {
    code: 'pharmacy.stock.check',
    description:
      'See the quantity available in this branch while prescribing (quantity only, no batches or prices)',
  },
  { code: 'pharmacy.masters.read', description: 'See the medicines and suppliers lists' },
  { code: 'pharmacy.masters.write', description: 'Add and edit medicines and suppliers' },
  { code: 'pharmacy.returns.approve', description: 'Approve customer returns' },
  { code: 'pharmacy.reports.read', description: 'See the pharmacy reports' },
  { code: 'pharmacy.settings.write', description: 'Change the pharmacy settings' },
];
