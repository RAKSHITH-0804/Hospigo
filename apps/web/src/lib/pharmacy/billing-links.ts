/** Addresses of the Pharmacy billing pages, once (the pages themselves live under app/app/pharmacy). */
export const COUNTER_HREF = '/app/pharmacy/counter';
export const billPrintHref = (saleId: string): string =>
  `/app/pharmacy/bills/${encodeURIComponent(saleId)}/print`;
