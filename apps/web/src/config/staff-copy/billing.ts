/** Words of the Billing area (the money screens shown together). The report's own words stay in opd.ts. */
export const billingCopy = {
  nav: {
    title: 'Billing',
    label: 'Billing sections',
    refunds: 'Refunds',
  },
  tabs: {
    collection: 'Daily collection',
    refunds: 'Refunds and approvals',
    bills: 'Bills',
    dues: 'Dues',
  } as Record<string, string>,
  refunds: {
    opdTitle: 'OPD refund requests',
    ipdTitle: 'Inpatient deposit refunds',
    ipdDescription: 'Deposit refunds waiting for a decision, and those decided in the last 7 days.',
    pharmacyTitle: 'Pharmacy returns',
    pharmacyDescription: 'Returns already made. Nothing here waits for a decision.',
  },
  bills: {
    title: 'Bills',
    listsLabel: 'Kind of bill',
    lists: {
      consultation: 'Consultation',
      tests: 'Tests and scans',
      pharmacy: 'Pharmacy',
      deposits: 'IPD deposits',
    } as Record<string, string>,
    consultation: {
      title: 'Consultation bills',
      description: 'Consultation bills of this branch, newest first.',
      search: 'Search by bill number, receipt number, UHID or name',
      empty: 'No bill matches.',
      emptyAll: 'No consultation bill yet.',
    },
    deposits: {
      title: 'Deposit receipts',
      description: 'Inpatient deposit receipts of this branch, newest first.',
      search: 'Search by receipt number, IP number, UHID or name',
      empty: 'No receipt matches.',
      emptyAll: 'No deposit receipt yet.',
    },
    columns: {
      date: 'Date',
      bill: 'Bill',
      receipt: 'Receipt',
      patient: 'Patient',
      doctor: 'Doctor',
      admission: 'IP number',
      mode: 'Paid by',
      amount: 'Amount',
      actions: 'Actions',
    },
    refunded: '{amount} returned',
    print: 'Print',
    loadError: 'The list could not be loaded.',
  },
  dues: {
    title: 'Dues',
  },
  collection: {
    pharmacyTitle: 'Pharmacy',
    pharmacyNote:
      'Money taken at the pharmacy (sales and dues paid) less money returned. Sales on credit are not counted until paid.',
    pharmacyNone: 'No pharmacy money on this day.',
    pharmacyLedgerOk: 'Matches the pharmacy ledger',
    pharmacyLedgerBad: 'The pharmacy ledger does not match this block. Tell your administrator.',
    pharmacyLedgerFiltered: 'The pharmacy ledger check is made for the whole day, without filters.',
    leftOut: {
      NOT_ALLOWED: 'Pharmacy money is not in this total: your login cannot see pharmacy reports.',
      OTHER_BRANCH:
        'Pharmacy money is not in this total: it is added only for the branch you are signed in to.',
      FILTER:
        'Pharmacy money is not in this total: it cannot be split by doctor, department, bill type or test.',
    } as Record<string, string>,
    overallTitle: 'All money of the day',
    overallTitleLeftOut: 'Money of the day without pharmacy',
    colSource: 'From',
    lines: {
      CONSULTATION: 'Consultation',
      INVESTIGATION: 'Lab and scans',
      IPD_DEPOSIT: 'IPD deposits',
      PHARMACY: 'Pharmacy',
    } as Record<string, string>,
    total: 'Total',
    totalLeftOut: 'Total without pharmacy',
    depositsTitle: 'Inpatient deposits',
    depositsTaken: 'Deposits taken',
    depositsReturned: 'Deposits returned',
    depositsNoteDay: 'On this day, with the filters above',
    depositsHeldNow: 'Held now',
    depositsNoteNow: 'As of now, open admissions. The date and filters do not change it.',
    depositsRule:
      'Held now is the most that can still be returned. Admissions with discounts above charges are not counted.',
    menuCsvNoPharmacy: 'Download CSV (without pharmacy)',
    menuExcelNoPharmacy: 'Download Excel (without pharmacy)',
  },
} as const;
