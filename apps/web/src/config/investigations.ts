import { RADIOLOGY_PERMISSION as R } from '@/config/radiology-permissions';

/** The Investigations page of the hospital menu: lab tests and scans at reception. */
export const INVESTIGATIONS_HREF = '/app/investigations';

export const INVESTIGATIONS_TABS = ['bill', 'receipts', 'status'] as const;
export type InvestigationsTab = (typeof INVESTIGATIONS_TABS)[number];

/**
 * What a person may open on the Investigations page. 'combined' bills lab tests and scans together (the reception);
 * 'scans' is the scan-only billing desk of a big hospital. The API checks every call again.
 */
export type InvestigationsAccess = {
  bill: 'combined' | 'scans' | null;
  receipts: boolean;
  /** The read-only scan status list (needs Radiology on and radiology.status.read). */
  status: boolean;
};

export function investigationsAccess(
  permissions: readonly string[] | undefined,
  enabledModules: readonly string[],
): InvestigationsAccess {
  const may = (code: string) => (permissions ?? []).includes(code);
  const opd = enabledModules.includes('OPD');
  const radiology = enabledModules.includes('RADIOLOGY');
  const bill =
    opd && may('opd.investigations.bill') && may('opd.billing.collect')
      ? 'combined'
      : radiology && may(R.ordersRead) && may(R.billsCollect)
        ? 'scans'
        : null;
  const receipts = (opd && may('opd.billing.read')) || (radiology && may(R.billsRead));
  const status = radiology && may(R.statusRead);
  return { bill, receipts, status };
}

export const hasInvestigations = (a: InvestigationsAccess): boolean =>
  a.bill !== null || a.receipts || a.status;
