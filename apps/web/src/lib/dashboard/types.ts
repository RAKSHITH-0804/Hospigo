export type DashboardSummary = {
  branchId: string;
  sections: {
    money: boolean;
    queue: boolean;
    vitals: boolean;
    doctor: boolean;
    approvals: boolean;
  };
  today: {
    registrations: number;
    visits: number;
    waiting: number;
    completed: number;
    longWaiting: number | null;
    /** The hospital's own number of minutes after which a wait is long. */
    longWaitMinutes: number;
    collectionPaise: number | null;
  };
  trend: Array<{ date: string; visits: number; collectionPaise: number | null }>;
  paymentMix: Array<{ mode: string; code: string; amountPaise: number }>;
  topDoctors: Array<{ doctor: string; doctorCode: string; visits: number }>;
  vitals: { waiting: number; recordedToday: number } | null;
  doctor: { myWaiting: number; mySeenToday: number } | null;
  pendingApprovals: number | null;
  /** What waits for an Admin in Inpatient, of the active branch. */
  ipd?: {
    refundsToApprove?: number;
    cancellationsToApprove?: number;
    discountsAboveCharges?: number;
    visitsWithoutFee?: number;
  } | null;
};
