/** The answer of GET /pharmacy/dashboard: every block is present only when the person may see it. */
export const API_PHARMACY_DASHBOARD = '/pharmacy/dashboard';

export type DashboardRx = {
  consultationId: string;
  patientName: string;
  token: string | null;
  doctorName: string;
  medicinesToGive: number;
  expiresInDays: number;
};

export type DashboardAnswer = {
  today: string;
  prescriptions?: { waiting: number; items: DashboardRx[] };
  lowStock?: {
    count: number;
    items: Array<{ medicineId: string; name: string; reorderLevel: number; onHand: number }>;
  };
  expiring?: {
    count: number;
    soonDays: number;
    items: Array<{
      medicineName: string;
      batchNumber: string;
      expiryDate: string;
      units: number;
      daysLeft: number;
    }>;
  };
  dues?: { customers: number; duePaise: number };
  /** Medicines whose stock is below 0 (sold before the goods were entered), this branch. */
  negativeStock?: { medicines: number };
  missingGst?: number;
  sales?: {
    bills: number;
    totalPaise: number;
    cashPaise: number;
    upiPaise: number;
    otherPaise: number;
    creditPaise: number;
    returnedPaise: number;
    returnCount: number;
  };
  lastDays?: Array<{ day: string; netPaise: number }>;
  topSelling?: Array<{
    name: string;
    unit: string | null;
    quantityUnits: number;
    amountPaise: number;
  }>;
  stockValuePaise?: number;
  setup?: { steps: Array<{ key: string; done: boolean }>; done: number; total: number };
  attention?: {
    missingGst: number;
    lowStockCount: number;
    lowStockNames: string[];
    expiringCount: number;
    expiringNames: string[];
    soonDays: number;
  };
};
