/** Pharmacy billing: the shapes of the API answers the screens read (money is always whole paise). */

export type Paged<T> = { page: number; pageSize: number; total: number; items: T[] };

export type MissingGstRow = { id: string; code: string; name: string; hsnCode: string | null };

export type LowStockRow = {
  id: string;
  code: string;
  name: string;
  reorderLevel: number;
  sellableUnits: number;
};

export type NearExpiryRow = {
  batchId: string;
  medicineId: string;
  code: string;
  name: string;
  batchNumber: string;
  expiryDate: string;
  quantityOnHand: number;
  daysLeft: number;
};

export type HomeSummary = {
  today: string;
  sales?: { bills: number; totalPaise: number; returnedPaise: number };
  dues?: { customers: number; duePaise: number };
  stock?: { lowStock: number; nearExpiry: number; soonDays: number };
  missingGst?: number;
  myShift?: { id: string; openedAt: string } | null;
  openShifts?: number;
};

export type Licence = {
  id: string;
  label: string;
  number: string;
  validFrom: string | null;
  validTo: string | null;
  active: boolean;
};

export type BusinessProfile = {
  id: string;
  branchId: string | null;
  legalName: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  billNumberFormat: string;
  creditNoteNumberFormat: string;
  receiptNumberFormat: string;
  footerText: string | null;
  active: boolean;
  licences: Licence[];
};

export type ProfileAnswer = {
  branch: BusinessProfile | null;
  hospitalDefault: BusinessProfile | null;
  effectiveProfileId: string | null;
};

export type BillingSettings = {
  roundingMode: 'NONE' | 'NEAREST' | 'DOWN';
  gstOnDiscountedPrice: boolean;
  printPaperDefault: 'A4' | 'A5' | 'TEXT';
  textCharsPerLine: number;
  defaultExpiryStopMonths: number;
  creditLimitDefaultPaise: number | null;
  allowOfferStacking: boolean;
  returnMaxDays: number | null;
  returnNeedsApproval: boolean;
  requireOpenShift: boolean;
};

export type CounterRow = { id: string; name: string; active: boolean; busy: boolean };
