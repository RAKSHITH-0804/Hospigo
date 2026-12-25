/** The daily collection report as the API sends it (Step 7-1). Money is whole paise. */
export type CollectionRow = {
  key: string;
  name: string;
  payments: number;
  refunds: number;
  collectedPaise: number;
  refundedPaise: number;
  netPaise: number;
  /** Only on the doctor and branch rows. */
  visits?: number;
};

/** Pharmacy money of the day: included, or left out with its reason and no amount. */
export type PharmacyBlock =
  | {
      status: 'INCLUDED';
      payments: number;
      refunds: number;
      collectedPaise: number;
      refundedPaise: number;
      netPaise: number;
      byMode: CollectionRow[];
      ledger: { paymentPaise: number; refundPaise: number; matches: boolean | null };
    }
  | { status: 'LEFT_OUT'; reason: 'NOT_ALLOWED' | 'OTHER_BRANCH' | 'FILTER' };

/** Tests billed that day (a test line of an investigations bill): how many and the billed amount. */
export type TestRow = { key: string; name: string; count: number; billedPaise: number };

export type DailyCollectionReport = {
  date: string;
  timezone: string;
  branches: Array<{ id: string; code: string; name: string }>;
  combined: boolean;
  totals: {
    payments: number;
    refunds: number;
    collectedPaise: number;
    refundedPaise: number;
    netPaise: number;
  };
  /** The visit numbers are null with a bill type, test or payment mode filter. */
  counts: { visits: number | null; visitsCancelled: number | null; bills: number };
  /** Null or missing: no pharmacy in the branches of this report. */
  pharmacy?: PharmacyBlock | null;
  /** The report's totals plus the pharmacy block when it is included (the API works it out). */
  overall?: {
    collectedPaise: number;
    refundedPaise: number;
    netPaise: number;
  };
  /** Inpatient deposits: taken and returned on the report's day, and what can still be returned now. */
  deposits?: {
    takenPaise: number;
    returnedPaise: number;
    heldNowPaise: number;
    heldAsOf: string;
  };
  byMode: CollectionRow[];
  byDoctor: CollectionRow[];
  byBillType: CollectionRow[];
  /** "(none)" is a doctor without a department. */
  byDepartment: CollectionRow[];
  byTest: TestRow[];
  byBranch: CollectionRow[];
  /** `matches` is null when a filter is on: the ledger has no such split to compare with. */
  ledger: { paymentPaise: number; refundPaise: number; matches: boolean | null };
  /** The filters that were applied. */
  filters: Record<string, string>;
};

/** What the dropdowns of the report screen offer (all of it this hospital's own). */
export type ReportFilterOptions = {
  branches: Array<{ id: string; code: string; name: string }>;
  activeBranchId: string;
  canAllBranches: boolean;
  doctors: Array<{ code: string; name: string }>;
  paymentModes: Array<{ code: string; name: string }>;
  departments: string[];
  billTypes: string[];
  tests: Array<{ code: string; name: string }>;
};
