/** The two lists of the Billing area as the API sends them. Money is whole paise. */
export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

export type ConsultationBillRow = {
  id: string;
  visitId: string;
  billNumber: string;
  receiptNumbers: string[];
  createdAt: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  patient: { uhid: string; name: string };
  doctorName: string | null;
};

export type DepositReceiptRow = {
  id: string;
  receiptNumber: string;
  createdAt: string;
  admissionId: string;
  ipNumber: string;
  patient: { uhid: string; name: string };
  amountPaise: number;
  refundedPaise: number;
  modes: string[];
};

export const API_CONSULTATION_BILLS = '/opd/consultation-bills';
export const API_DEPOSIT_RECEIPTS = '/ipd/deposit-receipts';
