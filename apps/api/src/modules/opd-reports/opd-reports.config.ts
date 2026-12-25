/** OPD reports: limits and names in one place. Money is always integer paise. */
export const OPD_REPORTS_CONFIG = {
  /** Earliest day a report can be asked for (the product did not exist before). */
  earliestDate: '2020-01-01',
  /** The only value `branch` may take: the combined report of every branch (hospital-wide access). */
  allBranches: 'ALL',
  /**
   * The daily collection opens on a branch where ANY of these is switched on: each of them brings money in. The
   * permission (opd.reports.read) is asked as before.
   */
  modules: ['OPD', 'IPD', 'RADIOLOGY', 'PHARMACY'] as const,
  /** Pharmacy money is a block of its own, for who also holds the pharmacy report right. */
  pharmacyModule: 'PHARMACY',
  pharmacyPermission: 'pharmacy.reports.read',
  csvContentType: 'text/csv; charset=utf-8',
  /** Excel needs this mark to read a UTF-8 file correctly. */
  csvBom: '﻿',
  csvFileNamePrefix: 'collection-',
  /** Bill types a report can be narrowed to. */
  billTypes: ['CONSULTATION', 'INVESTIGATION'] as const,
  /**
   * Inpatient deposits have no bill: they are their own group in "by bill type" and in that filter. The filter
   * is offered only where deposits exist.
   */
  depositGroup: { key: 'IPD_DEPOSIT', name: 'IPD deposit' },
  /** Tests offered in the dropdown (a hospital rarely has more; the list is cut here). */
  maxTestOptions: 2000,
  xlsxContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

export const OPD_REPORT_AUDIT = {
  viewed: 'OPD_REPORT_VIEW',
  exported: 'OPD_REPORT_EXPORT',
} as const;
