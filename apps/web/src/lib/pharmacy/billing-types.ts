/** Pharmacy billing: the shapes of the API answers the screens read (money is always whole paise). */

export type Paged<T> = { page: number; pageSize: number; total: number; items: T[] };

export type HomeSummary = {
  today: string;
  sales?: { bills: number; totalPaise: number; returnedPaise: number };
  dues?: { customers: number; duePaise: number };
  stock?: { lowStock: number; nearExpiry: number; soonDays: number };
  missingGst?: number;
  myShift?: { id: string; openedAt: string } | null;
  openShifts?: number;
};
