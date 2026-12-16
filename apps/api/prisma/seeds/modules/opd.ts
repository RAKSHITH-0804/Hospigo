/** Part of the reference catalog (see ./index.ts). One file per module, so two developers never edit the same list. */
export const modules = [{ code: 'OPD', name: 'Outpatient' }] as const;

export const permissions = [
  { code: 'opd.masters.read', description: 'Read OPD masters' },
  { code: 'opd.masters.write', description: 'Write OPD masters' },
  { code: 'opd.prices.write', description: 'Write OPD prices and fees' },
  { code: 'opd.settings.write', description: 'Write OPD settings' },
  { code: 'opd.visits.create', description: 'Create an OPD visit and its consultation bill' },
  { code: 'opd.visits.read', description: 'Read OPD visits' },
  {
    code: 'opd.reportreview.create',
    description:
      'Raise a Report review visit when a patient returns with a ready scan report (no token, no fee); sees only that a report is ready',
  },
  { code: 'opd.billing.collect', description: 'Take payment for an OPD bill' },
  { code: 'opd.billing.read', description: 'Read OPD bills and receipts' },
  { code: 'opd.queue.read', description: 'Read the OPD queue (own queue for a doctor)' },
  { code: 'opd.vitals.read', description: 'Read visit vitals' },
  { code: 'opd.vitals.write', description: 'Record and correct visit vitals' },
  { code: 'opd.notes.read', description: 'Read consultation notes and prescriptions' },
  { code: 'opd.notes.write', description: 'Write consultation notes and prescriptions' },
  {
    code: 'opd.prints.clinical',
    description:
      'Print the prescription and the patient report of a COMPLETED visit (no notes screen)',
  },
  { code: 'opd.investigations.order', description: 'Order tests during a consultation' },
  { code: 'opd.investigations.bill', description: 'See ordered tests and bill them' },
  { code: 'opd.refunds.request', description: 'Ask for a refund or a visit cancellation' },
  {
    code: 'opd.refunds.approve',
    description: 'Approve or reject refund and cancellation requests',
  },
  { code: 'opd.reports.read', description: 'Read the OPD collection reports' },
  {
    code: 'opd.doctors.read',
    description: 'Read the doctors of the hospital with their profile details',
  },
  {
    code: 'opd.doctors.write',
    description: 'Correct the profile details and department of a doctor',
  },
  { code: 'opd.doctors.own', description: 'Read and edit your own doctor profile' },
  {
    code: 'opd.notes.amend',
    description: 'Change a completed consultation as a new version (with a reason)',
  },
] as const;
