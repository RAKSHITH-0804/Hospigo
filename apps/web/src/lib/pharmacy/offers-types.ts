/** Pharmacy billing, offers: the shapes of the API answers (money in whole paise, percent in basis points). */

export type OfferRow = {
  id: string;
  name: string;
  kind: 'PERCENT' | 'AMOUNT';
  value: number;
  mode: 'AUTO' | 'COUPON';
  couponCode: string | null;
  validFrom: string;
  validTo: string;
  active: boolean;
};

export type OfferView = OfferRow & {
  appliesTo: 'ALL' | 'ITEMS' | 'CATEGORIES';
  maxUses: number | null;
  maxPerCustomer: number | null;
  minBillPaise: number | null;
  medicineIds: string[];
  categories: string[];
  uses: number;
  discountGivenPaise: number;
};
