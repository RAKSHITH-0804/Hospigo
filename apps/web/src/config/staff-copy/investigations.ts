/** Staff copy of the Investigations page (lab tests and scans at reception). staff-copy/index.ts wires it in. */
export const investigationsCopy = {
  nav: { title: 'Investigations' },
  pageTitles: { home: 'Investigations', receipts: 'Receipts' },
  tabs: {
    label: 'Investigations sections',
    bill: 'Tests to bill',
    receipts: 'Receipts',
  },
  /** The small tag on a scan in a list of lab tests and scans. */
  scanTag: 'Scan',
  noPermission: {
    title: 'You do not have access to this page.',
    description: 'Ask an administrator for the permission to bill tests or see receipts.',
  },
  /** After the money is taken, in the same panel. */
  paid: {
    title: 'Paid',
    titleFree: 'Billed',
    line: '{name}: bill {bill}',
    receipt: 'receipt {number}',
    amount: 'Paid {amount}',
    printReceipt: 'Print receipt',
    done: 'Done',
    scanNote: 'Scans: the patient shows this receipt at the Radiology department.',
  },
  receipts: {
    title: 'Receipts',
    description:
      'Bills of lab tests and scans. Search by bill number, receipt number, UHID or name; print the receipt again or ask for a refund.',
    loadError: 'The receipts could not be loaded.',
    retry: 'Try again',
    searchLabel: 'Search receipts',
    searchPlaceholder: 'Bill, receipt, UHID or name',
    empty: 'No receipt matches your search.',
    emptyAll: 'No test or scan has been billed yet.',
    columns: {
      date: 'Date',
      bill: 'Bill',
      receipt: 'Receipt',
      patient: 'Patient',
      doctor: 'Doctor',
      items: 'Tests and scans',
      amount: 'Paid',
      actions: '',
    },
    print: 'Print receipt',
    printLabel: 'Print the receipt of bill {bill}',
    refunded: 'Refunded {amount}',
  },
  print: {
    pageTitle: 'Investigation receipt',
    title: 'Investigation receipt',
    notFound: 'This bill was not found.',
    duplicate: 'DUPLICATE',
    noRefundNote: 'No refund once the scan is done.',
  },
} as const;
