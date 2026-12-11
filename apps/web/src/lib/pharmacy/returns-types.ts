/** Pharmacy billing, returns and credit notes: the shapes of the API answers (money in whole paise). */
import type { UnitLevel } from '@/lib/pharmacy/billing-format';

export type ReturnRow = {
  id: string;
  creditNoteNumber: string;
  saleNumber: string | null;
  reason: string;
  totalPaise: number;
  refundPaise: number;
  createdAt: string;
};

export type ReturnView = {
  id: string;
  creditNoteNumber: string;
  saleId: string;
  saleNumber: string;
  customerName: string | null;
  reason: string;
  createdAt: string;
  createdByName: string | null;
  totalPaise: number;
  taxablePaise: number;
  gstPaise: number;
  refundPaise: number;
  dueReductionPaise: number;
  lines: Array<{
    lineNo: number;
    saleLineNo: number | null;
    medicineName: string | null;
    batchNumber: string | null;
    gstRateBp: number | null;
    unit: UnitLevel;
    quantity: number;
    quantityUnits: number;
    amountPaise: number;
    taxablePaise: number;
    gstPaise: number;
    disposition: 'RESTOCK' | 'DAMAGED' | 'EXPIRED';
  }>;
  refunds: Array<{ modeName: string | null; amountPaise: number; referenceNo: string | null }>;
};

export type CreditNotePrint = ReturnView & {
  header: {
    legalName: string;
    addressLines: string[];
    phone: string | null;
    gstin: string | null;
    licences: string[];
  };
  footerText: string | null;
};

export type SaleReturnsAnswer = {
  items: Array<{
    id: string;
    creditNoteNumber: string;
    totalPaise: number;
    refundPaise: number;
    createdAt: string;
  }>;
};
