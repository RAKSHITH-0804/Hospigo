import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import type { StockBreakdown } from './stock-types';

/** The doctor's stock check: the quantity that can be sold in this branch today (quantity only). */

const PHARMACY_AVAILABILITY_ROUTE = '/api/staff/pharmacy/stock/availability';

export type Availability = {
  medicineId: string;
  availableUnits: number;
  available: StockBreakdown;
  inStock: boolean;
  offForBranch: boolean;
  /** Brand names of the same medicine (same composition and strength) that are in stock here. */
  sameInStock?: string[];
  unit: string | null;
  packUnit: string | null;
  unitsPerPack: number;
  packsPerBox: number | null;
};

export const getAvailability = (
  medicineIds: readonly string[],
  signal?: AbortSignal,
): Promise<PatientsApiResult<{ today: string; items: Availability[] }>> =>
  patientsApi<{ today: string; items: Availability[] }>(
    `${PHARMACY_AVAILABILITY_ROUTE}?medicineIds=${encodeURIComponent(medicineIds.join(','))}`,
    { signal },
  );
