import { staffCopy } from '@/config/staff-copy';

/** The words for a bill type of the collection report; an unknown one is shown as sent. */
export function billTypeLabel(key: string, fallback: string = key): string {
  const copy = staffCopy.opd.reports;
  switch (key) {
    case 'CONSULTATION':
      return copy.billTypeConsultation;
    case 'INVESTIGATION':
      return copy.billTypeInvestigation;
    case 'IPD_DEPOSIT':
      return copy.billTypeIpdDeposit;
    default:
      return fallback;
  }
}
