/**
 * Plain words for the permissions in the Add / Change role window. Display only: keyed by the
 * permission code, which stays exactly as the API sends it. A code that is not listed here shows the
 * description from the catalogue.
 */
type PermissionWords = { label: string; help?: string };

export const rolePermissionCopy = {
  search: 'Search permissions',
  noMatch: 'No permission matches your search.',
  sectionCount: '{n} of {total} ticked',
  selectAll: 'Select all',
  clear: 'Clear',
  heldByOne: '1 person holds this role: take it off them in Settings, Staff first',
  heldByMany: '{n} people hold this role: take it off them in Settings, Staff first',
  words: {
    'audit.read': {
      label: 'See the activity log',
      help: 'Who did what. A Super Admin sees the whole hospital, an Admin only their branches.',
    },
    'hospital.settings.read': { label: 'See hospital settings' },
    'hospital.settings.write': { label: 'Change hospital settings' },
    'branch.read': { label: 'See branches' },
    'branch.write': { label: 'Add and change branches' },
    'user.read': { label: 'See staff' },
    'user.write': {
      label: 'Add and change staff',
      help: 'A person with this becomes an Admin.',
    },
    'role.read': { label: 'See roles' },
    'role.write': {
      label: 'Add and change roles',
      help: 'A person with this becomes an Admin.',
    },
    'module.read': {
      label: 'See the modules of the hospital',
      help: 'Which parts of Hospigo the hospital has taken.',
    },
    'patients.registry.read': { label: 'See patient records' },
    'patients.registry.write': { label: 'Register and change patients' },
    'patients.history.view_all': {
      label: 'See the full history of any patient',
      help: 'Viewing only. Each view is written in the activity log.',
    },
    'print.templates.choose': {
      label: 'Choose print designs and logos',
      help: 'From the Indigo library, for this hospital or branch.',
    },
    'print.templates.manage': {
      label: 'Make print designs and logos',
      help: 'For Indigo only. A hospital role never has this.',
    },
    'opd.masters.read': {
      label: 'See the OPD lists',
      help: 'Departments, doctors, tests and other set-up lists.',
    },
    'opd.masters.write': {
      label: 'Change the OPD lists',
      help: 'Departments, doctors, tests and other set-up lists.',
    },
    'opd.prices.write': { label: 'Change OPD prices and fees' },
    'opd.settings.write': { label: 'Change OPD settings' },
    'opd.visits.create': { label: 'Start an OPD visit and its consultation bill' },
    'opd.visits.read': { label: 'See OPD visits' },
    'opd.reportreview.create': {
      label: 'Start a report review visit',
      help: 'When a patient returns with a ready scan report. No token and no fee.',
    },
    'opd.billing.collect': { label: 'Take OPD payments' },
    'opd.billing.read': { label: 'See OPD bills and receipts' },
    'opd.queue.read': { label: 'See the OPD queue', help: 'A doctor sees only their own queue.' },
    'opd.vitals.read': { label: 'See vitals' },
    'opd.vitals.write': { label: 'Record and correct vitals' },
    'opd.notes.read': { label: 'See consultation notes and prescriptions' },
    'opd.notes.write': { label: 'Write consultation notes and prescriptions' },
    'opd.notes.amend': {
      label: 'Correct a finished consultation',
      help: 'The old one is kept and a reason is needed.',
    },
    'opd.prints.clinical': {
      label: 'Print prescriptions and patient reports',
      help: 'Only for finished visits. Does not open the notes screen.',
    },
    'opd.refunds.request': { label: 'Ask for a refund or visit cancellation' },
    'opd.refunds.approve': { label: 'Approve refunds and cancellations' },
    'opd.reports.read': { label: 'See OPD collection reports' },
    'opd.doctors.read': { label: 'See doctor profiles' },
    'opd.doctors.write': { label: 'Correct doctor profiles and departments' },
    'opd.doctors.own': { label: 'Edit their own doctor profile' },
    'ipd.board.read': { label: 'See which beds are free' },
    'ipd.setup.write': {
      label: 'Change the Inpatient set-up',
      help: 'Rooms, beds, rates, deposit alert and IP numbers.',
    },
    'ipd.insurance.manage': {
      label: 'Handle insurance',
      help: 'Record the insurer and amounts, and follow what the insurer still owes.',
    },
    'ipd.discharge': { label: 'Discharge a patient', help: 'For the consultant doctor.' },
    'ipd.sheets.sign': {
      label: 'Sign Inpatient sheets',
      help: 'A signed sheet cannot be changed.',
    },
    'ipd.tally.write': { label: 'Record daily visits and procedures' },
    'ipd.tally.sign': { label: 'Sign the daily visits and procedures' },
    'ipd.indent.raise': { label: 'Ask for medicines for an admitted patient' },
    'pharmacy.inbox.read': { label: 'See prescriptions sent to the pharmacy' },
    'pharmacy.stock.adjust': { label: 'Correct stock', help: 'A written reason is needed.' },
    'pharmacy.stock.audit': { label: 'Approve a stock count' },
    'pharmacy.stock.import': { label: 'Approve or undo opening stock upload' },
    'pharmacy.stock.check': {
      label: 'See medicine quantity while prescribing',
      help: 'This branch only. No batches or prices.',
    },
    'pharmacy.masters.read': { label: 'See medicines and suppliers' },
    'pharmacy.register.read': { label: 'See the Schedule H1 and X register' },
    'radiology.dashboard.read': { label: 'See the Radiology dashboard' },
    'radiology.orders.create': {
      label: 'Order a scan at reception',
      help: 'Without a doctor visit, for another day or an emergency.',
    },
    'radiology.scan.perform': {
      label: 'Do scans',
      help: 'Record consent, mark a scan done, and record contrast and film used.',
    },
    'radiology.report.replace': {
      label: 'Type and edit reports',
      help: 'For the radiologist only.',
    },
    'radiology.report.version': {
      label: 'Upload a corrected report file',
      help: 'For the radiologist, who has checked the file.',
    },
    'radiology.status.read': { label: 'See scan status', help: 'Viewing only.' },
    'radiology.catalogue.read': { label: 'See scans and prices' },
    'radiology.catalogue.write': { label: 'Add and change scans and prices' },
    'radiology.import': { label: 'Upload the scan list from Excel' },
  } as Record<string, PermissionWords>,
} as const;
