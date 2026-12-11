/** Pharmacy billing, shifts and the department summary: the shapes of the API answers (money in whole paise). */

export type ShiftRow = {
  id: string;
  status: 'OPEN' | 'CLOSED';
  openedAt: string;
  closedAt: string | null;
  userName: string | null;
  counterName: string | null;
  differencePaise: number | null;
};

export type ShiftView = {
  id: string | null;
  counterId?: string;
  counterName?: string | null;
  userId?: string;
  userName?: string | null;
  status?: 'OPEN' | 'CLOSED';
  openingFloatPaise?: number;
  openedAt?: string;
  closedAt?: string | null;
  differenceReason?: string | null;
  billCount?: number;
  billedPaise?: number;
  collectedPaise?: number;
  counts?: Array<{
    paymentModeId: string;
    modeName: string | null;
    expectedPaise: number;
    countedPaise: number;
    differencePaise: number;
  }>;
  expectedNow?: Array<{
    paymentModeId: string;
    modeName: string | null;
    expectedPaise: number;
  }> | null;
};

export type DepartmentSummary = {
  departments: Array<{
    department: string;
    bills: number;
    units: number;
    totalPaise: number;
    medicines: Array<{ medicineId: string; medicineName: string; units: number }>;
  }>;
};
