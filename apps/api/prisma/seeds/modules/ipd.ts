/** Part of the reference catalog (see ./index.ts). One file per module, so two developers never edit the same list. */
// The permission codes of the Inpatient module live here (and nowhere else).
export const modules = [{ code: 'IPD', name: 'Inpatient' }] as const;

export const permissions: readonly { code: string; description: string }[] = [
  { code: 'ipd.board.read', description: 'See the bed board (which beds are free or taken)' },
  { code: 'ipd.admissions.read', description: 'See admitted patients and their admissions' },
  { code: 'ipd.admissions.create', description: 'Admit a patient' },
  { code: 'ipd.beds.allot', description: 'Give a bed to an admitted patient, or move them' },
  { code: 'ipd.deposits.collect', description: 'Take a deposit for an admission' },
  { code: 'ipd.refunds.request', description: 'Ask for a refund on an admission' },
  { code: 'ipd.refunds.approve', description: 'Approve or refuse a refund on an admission' },
  { code: 'ipd.discounts.approve', description: 'Approve a discount on an admission bill' },
  {
    code: 'ipd.setup.write',
    description: 'Change the Inpatient set-up (rooms, beds, rates, deposit alert, IP numbers)',
  },
  { code: 'ipd.charges.read', description: 'See the charges of an admission' },
  { code: 'ipd.charges.write', description: 'Add a charge to an admission' },
  {
    code: 'ipd.insurance.manage',
    description: 'Record the insurer and the amounts of an admission, and follow insurer dues',
  },
  { code: 'ipd.discharge.request', description: 'Ask for a patient to be discharged' },
  { code: 'ipd.discharge', description: 'Discharge a patient (the consultant doctor)' },
  { code: 'ipd.sheets.read', description: 'Read the Inpatient sheets of a patient' },
  { code: 'ipd.sheets.write', description: 'Fill in Inpatient sheets' },
  { code: 'ipd.sheets.sign', description: 'Sign Inpatient sheets (a signed sheet is locked)' },
  { code: 'ipd.tally.write', description: 'Record visits and procedures in the tally' },
  { code: 'ipd.tally.sign', description: 'Sign the tally of visits and procedures' },
  {
    code: 'ipd.orders.raise',
    description: 'Order investigations and scans for an admitted patient',
  },
  {
    code: 'ipd.indent.raise',
    description: 'Ask for medicines and items for an admitted patient (indent)',
  },
];
