/** Pharmacy billing, the bills: the shapes of the API answers (money is whole paise). */
import type { UnitLevel } from '@/lib/pharmacy/billing-format';

export type SaleRow = {
  id: string;
  saleNumber: string;
  createdAt: string;
  customerName: string | null;
  saleKind: string;
  totalPaise: number;
  paidPaise: number;
  paymentStatus: string;
  lineCount: number;
};

export type SaleLineView = {
  lineNo: number;
  medicineId: string;
  medicineName: string;
  manufacturer: string | null;
  hsnCode: string | null;
  schedule: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  unit: UnitLevel;
  quantity: number;
  quantityUnits: number;
  returnedUnits: number;
  priceChanged: boolean;
  originalUnitPricePaise: number | null;
  enteredUnitPricePaise: number | null;
  priceChangeReason: string | null;
  amountPaise: number;
  discountPaise: number;
  discountReason: string | null;
  gstRateBp: number | null;
  ratePaise: number;
  unitRatePaise: number;
  gstPaise: number;
  lineTotalPaise: number;
};

export type SaleView = {
  id: string;
  saleNumber: string;
  saleKind: string;
  departmentName: string | null;
  createdAt: string;
  billedByName: string | null;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  doctorName: string | null;
  mrpTotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  reversedPaise: number;
  duePaise: number;
  paymentStatus: string;
  lines: SaleLineView[];
  payments: Array<{
    id: string;
    modeName: string | null;
    amountPaise: number;
    referenceNo: string | null;
    paidAt: string;
  }>;
};

/** BILL is the printed bill (211 x 147 mm, landscape); A4 and A5 are kept for old settings and are printed as BILL. */
export type BillLayout = 'BILL' | 'A4' | 'A5' | 'TEXT';

export type PrintData = {
  layout: BillLayout;
  duplicate: boolean;
  header: {
    legalName: string;
    addressLines: string[];
    phone: string | null;
    email: string | null;
    gstin: string | null;
    licences: string[];
  };
  saleNumber: string;
  dateText: string;
  timeText: string;
  customerName: string | null;
  patientUhid: string | null;
  payments: Array<{ modeName: string; amountPaise: number; referenceNo: string | null }>;
  balanceDuePaise: number;
  doctorName: string | null;
  departmentName: string | null;
  billedByName: string | null;
  footerText: string | null;
  lines: Array<{
    quantity: number;
    unit: UnitLevel;
    medicineName: string;
    manufacturer: string | null;
    batchNumber: string;
    expiryText: string;
    ratePaise: number;
    taxablePaise: number;
    gstRateBp: number | null;
    gstPaise: number;
    lineTotalPaise: number;
  }>;
  gstPaise: number;
  taxablePaise: number;
  discountPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  charsPerLine: number;
  text: string | null;
};
