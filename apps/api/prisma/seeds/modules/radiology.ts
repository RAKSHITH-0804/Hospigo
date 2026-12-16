/** Part of the reference catalog (see ./index.ts). One file per module, so two developers never edit the same list. */
// The permission codes of the Radiology module live here (and nowhere else).
export const modules = [{ code: 'RADIOLOGY', name: 'Radiology' }] as const;

export const permissions: readonly { code: string; description: string }[] = [
  {
    code: 'radiology.dashboard.read',
    description: 'See the Radiology dashboard blocks (work counts and low stock)',
  },
  {
    code: 'radiology.orders.read',
    description: 'See the scans the doctors have ordered and that wait to be billed',
  },
  {
    code: 'radiology.orders.create',
    description:
      'Raise a scan order at the reception without a doctor visit (another day, or an emergency)',
  },
  { code: 'radiology.bills.collect', description: 'Bill ordered scans and take the payment' },
  { code: 'radiology.bills.read', description: 'See scan bills and print them again' },
  { code: 'radiology.worklist.read', description: 'See the work list of paid scans' },
  {
    code: 'radiology.scan.perform',
    description: 'Record consent, mark a scan done and record the contrast and film used',
  },
  { code: 'radiology.report.upload', description: 'Upload the first report of a scan' },
  {
    code: 'radiology.report.replace',
    description: 'Type and edit a report on the website (the radiologist only)',
  },
  {
    code: 'radiology.report.version',
    description:
      'Upload a new version of a report file (the radiologist checks and changes the file)',
  },
  {
    code: 'radiology.status.read',
    description: 'See the status of the scans of the branch (read only, no scan actions)',
  },
  { code: 'radiology.report.read', description: 'Open and download scan reports' },
  { code: 'radiology.report.share', description: 'Send the report-ready message to the patient' },
  { code: 'radiology.stock.read', description: 'See the contrast and film counts' },
  {
    code: 'radiology.stock.adjust',
    description: 'Correct a contrast or film count with a written reason',
  },
  {
    code: 'radiology.catalogue.read',
    description: 'See the scans of the hospital and their prices',
  },
  { code: 'radiology.catalogue.write', description: 'Add and change scans and their prices' },
  { code: 'radiology.import', description: 'Upload the scan list from an Excel file' },
  { code: 'radiology.settings.write', description: 'Change the Radiology settings' },
  {
    code: 'radiology.reports.read',
    description: 'See the Radiology sales and totals (money and counts)',
  },
];
