/**
 * The patient overview summary (what the patient page shows without opening the Visits and Bills tabs): the last
 * three visits, the last three bills, the free follow-up window and the other patients with the same phone. The
 * numbers here are limits, not settings the screen may change.
 */
export const PATIENT_OVERVIEW_LIMITS = {
  /** Visits and bills listed (newest first). */
  recentVisits: 3,
  recentBills: 3,
  /** Other patients of the hospital that share the phone number. */
  samePhone: 3,
} as const;

const MS_PER_DAY = 86_400_000;

/**
 * The free follow-up window of the hospital's setting: it starts on the day of the patient's latest COMPLETED visit
 * and lasts `days` days (the same rule the price of a follow-up uses: free while `today - visit day <= days`).
 * `visitDate` and `today` are UTC-midnight dates of the hospital's calendar days. Returns the last free day (as
 * `yyyy-mm-dd`) while the window is open, otherwise null (also for a visit dated after today).
 */
export function followUpFreeUntil(visitDate: Date, today: Date, days: number): string | null {
  const since = Math.floor((today.getTime() - visitDate.getTime()) / MS_PER_DAY);
  if (days < 0 || since < 0 || since > days) {
    return null;
  }
  return new Date(visitDate.getTime() + days * MS_PER_DAY).toISOString().slice(0, 10);
}

export type OverviewVisit = {
  id: string;
  visitDate: string;
  createdAt: string;
  status: string;
  visitType: string;
  token: { label: string } | null;
  doctor: { name: string; department: string | null };
  /** The words reception typed. Everyone who may read visits sees this line. */
  receptionSymptoms: string | null;
  /** Consultation bill total; only for callers with opd.billing.read. */
  feePaise?: number | null;
  /** The doctor's diagnosis; only for callers with opd.notes.read (clinical information). */
  diagnosis?: string | null;
};

export type OverviewBill = {
  id: string;
  visitId: string;
  billNumber: string;
  billType: string;
  billDate: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  /** One number for a split payment (all its payments share the receipt). */
  receiptNumbers: string[];
  /** The payment modes used, for example `Cash` or `UPI + Cash`. */
  modes: string[];
};

export type PatientOverview = {
  registeredBranchName: string;
  /** null: the caller may not read visits (the screen hides the cards). */
  visits: { total: number; items: OverviewVisit[] } | null;
  /** null: the caller may not read bills. `netPaidPaise` is paid minus refunded over ALL the patient's bills here. */
  bills: { total: number; netPaidPaise: number; items: OverviewBill[] } | null;
  /**
   * Inpatient deposits of the patient in this branch. They have no bill, so `bills` leaves them out. Present
   * only for a caller with ipd.charges.read, and only when a deposit was taken.
   */
  ipdDeposits?: { depositPaise: number; refundedPaise: number };
  followUp: { until: string; days: number; doctorName: string } | null;
  samePhone: Array<{
    id: string;
    uhid: string;
    name: string;
    gender: string | null;
    ageYears: number | null;
  }>;
};
