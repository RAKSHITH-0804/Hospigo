/** Pharmacy billing, the counter: the shapes of the API answers and of the basket kept in memory only. */
import type { UnitLevel } from '@/lib/pharmacy/billing-format';

export type BlockedReason = 'GST_NOT_SET' | 'OUT_OF_STOCK' | 'EXPIRED';

export type CounterMedicine = {
  id: string;
  code: string;
  name: string;
  manufacturer: string | null;
  schedule: string;
  unitsPerPack: number;
  packsPerBox: number | null;
  canBeSoldLoose: boolean;
  gstRateBp: number | null;
  sellableUnits: number;
  mrpPerPackPaise: number | null;
  gstSet: boolean;
  /** May go beyond the entered stock (not Schedule H1 or X, and there is an unexpired batch). */
  shortfallOk?: boolean;
  canSell: boolean;
  /** why it cannot be sold now (null when it can) */
  blockedReason?: BlockedReason | null;
};

/** One batch the counter may pick for a line (the API leaves out those inside the expiry stop window). */
export type CounterBatch = { id: string; batchNumber: string; expiryDate: string; units: number };

export type PaymentMode = { id: string; code: string; name: string; requiresReference: boolean };

export type QuoteLine = {
  lineNo: number;
  inputIndex: number;
  medicineId: string;
  medicineName: string;
  manufacturer: string | null;
  hsnCode: string | null;
  schedule: string;
  unit: UnitLevel;
  quantity: number;
  quantityUnits: number;
  /** Units of this line that go out as stock not yet entered (the batch will show below 0); 0 or absent for a normal line. */
  stockShortUnits?: number;
  stockEnteredUnits?: number;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  nearExpiry: boolean;
  listUnitPricePaise: number;
  priceChanged: boolean;
  enteredUnitPricePaise: number | null;
  amountPaise: number;
  discountPaise: number;
  offerId: string | null;
  gstRateBp: number | null;
  ratePaise: number;
  /** the price of ONE entered unit without GST (what the bill prints as Rate) */
  unitRatePaise: number;
  gstPaise: number;
  lineTotalPaise: number;
  needsRegister: boolean;
};

export type QuoteTotals = {
  mrpTotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstPaise: number;
  roundOffPaise: number;
  totalPaise: number;
};

export type Quote = {
  today: string;
  roundingMode: string;
  lines: QuoteLine[];
  totals: QuoteTotals;
  offer: { offerId?: string; name?: string; code?: string | null } | null;
};

export type SaleResult = {
  id: string;
  saleNumber: string;
  totalPaise: number;
  paidPaise: number;
  duePaise: number;
  paymentStatus: string;
  replay: boolean;
};

export type ShiftNow = {
  id: string | null;
  counterName?: string | null;
  openedAt?: string;
};

/** A prescription of the inbox brought to the counter ("Bill this"). */
export type CounterPrefill = {
  prescriptionId: string;
  patientName: string;
  /** the patient's phone, put in the Phone box of the bill (the pharmacist may change it) */
  patientPhone?: string;
  doctorName: string;
  items: Array<{
    prescriptionItemId: string;
    medicine: CounterMedicine;
    /** what the prescription asks for, as the counter sells it; null units = the prescription did not say */
    unit: UnitLevel;
    quantity: number;
    quantityKnown: boolean;
    /** the prescription's own words: dose, frequency, duration and the whole amount */
    prescribed?: string;
  }>;
  /** one sentence for each medicine that could not come across, with the exact reason */
  skipped: string[];
};

/** One line of the basket as the person edits it (text boxes stay text until they are sent). */
export type BasketLine = {
  key: string;
  medicine: CounterMedicine;
  unit: UnitLevel;
  quantity: string;
  /** rupees per entered unit, only when the price is changed */
  priceText: string;
  priceReason: string;
  /** rupees off this line */
  discountText: string;
  discountReason: string;
  prescriptionItemId?: string;
  /** what the doctor wrote for this line (shown under the name) */
  prescribedText?: string;
  /** a batch chosen by the pharmacist; empty = the API picks (earliest expiry first) */
  batchId?: string;
};

export type RegisterEntry = {
  patientName: string;
  patientAge: string;
  patientAddress: string;
  patientPhone: string;
  prescriberName: string;
  prescriberRegNo: string;
  rxDate: string;
};

export type PaymentEntry = { paymentModeId: string; amountText: string; referenceNo: string };

export type CounterCustomer = {
  id: string;
  name: string;
  phone: string | null;
  customerType: string;
  creditAllowed: boolean;
  creditLimitPaise: number | null;
};
