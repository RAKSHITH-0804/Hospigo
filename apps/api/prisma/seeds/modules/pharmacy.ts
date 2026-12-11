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
  // Billing codes (Parts 8 to 19). Defined together here; each part uses its own.
  { code: 'pharmacy.sales.read', description: 'See pharmacy sales lists, totals and bills' },
  {
    code: 'pharmacy.sales.pricechange',
    description: 'Change the selling price at the counter (a reason is recorded)',
  },
  {
    code: 'pharmacy.sales.discount',
    description: 'Give an ad-hoc discount (a reason is recorded)',
  },
  {
    code: 'pharmacy.offers.apply',
    description: 'Apply an automatic offer or a coupon at the counter',
  },
  { code: 'pharmacy.offers.manage', description: 'Create, change and switch off offers' },
  {
    code: 'pharmacy.credit.sell',
    description: 'Sell on credit to a customer an admin marked credit-allowed',
  },
  { code: 'pharmacy.credit.settle', description: 'Take a payment against dues' },
  {
    code: 'pharmacy.customers.write',
    description: 'Add and edit pharmacy customers and their credit',
  },
  { code: 'pharmacy.returns.create', description: 'Make a customer return with a credit note' },
  { code: 'pharmacy.shift.use', description: 'Open and close your own cash shift' },
  { code: 'pharmacy.shift.review', description: 'See every cash shift and its differences' },
  { code: 'pharmacy.register.read', description: 'See the Schedule H1 and X register report' },
  {
    code: 'pharmacy.department.supply',
    description: 'Record a restock sale for a hospital department (OT, Emergency)',
  },
];
