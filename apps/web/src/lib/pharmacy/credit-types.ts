/** Pharmacy billing, customers and dues: the shapes of the API answers (money is whole paise). */

export type CustomerType = 'WALK_IN' | 'OPD_PATIENT' | 'STAFF' | 'IPD';

export type CustomerRow = {
  id: string;
  name: string;
  phone: string | null;
  customerType: CustomerType;
  creditAllowed: boolean;
  creditLimitPaise: number | null;
  active: boolean;
};

export type CustomerView = CustomerRow & {
  patientId: string | null;
  staffUserId: string | null;
  ipdRef: string | null;
  effectiveCreditLimitPaise: number | null;
  outstandingPaise: number;
};

export type PurchasesAnswer = {
  customer: { id: string; name: string; phone: string | null; customerType: string };
  page: number;
  pageSize: number;
  total: number;
  items: Array<{
    id: string;
    saleNumber: string;
    createdAt: string;
    totalPaise: number;
    paymentStatus: string;
    lines: Array<{ medicineName: string; quantity: number; unit: 'LOOSE' | 'STRIP' | 'BOX' }>;
  }>;
};

export type DueRow = {
  customerId: string;
  name: string;
  phone: string | null;
  customerType: CustomerType;
  duePaise: number;
  bills: number;
  oldest: string;
  within30Paise: number;
  from31To60Paise: number;
  over60Paise: number;
};

export type DuesOf = {
  customer: CustomerView;
  bills: Array<{
    id: string;
    saleNumber: string;
    createdAt: string;
    totalPaise: number;
    duePaise: number;
  }>;
  receipts: Array<{ id: string; receiptNumber: string; totalPaise: number; createdAt: string }>;
};

export type ReceiptView = {
  id: string;
  receiptNumber: string;
  createdAt: string;
  totalPaise: number;
  customer: { id: string; name: string; phone: string | null };
  header: {
    legalName: string;
    addressLine1: string;
    addressLines?: string[];
    phone?: string | null;
    gstin: string | null;
  };
  receivedByName: string | null;
  payments: Array<{
    saleId: string;
    saleNumber: string | null;
    modeName: string | null;
    amountPaise: number;
    referenceNo: string | null;
  }>;
  replay?: boolean;
};
