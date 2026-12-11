/** Addresses of the Pharmacy billing pages, once (the pages themselves live under app/app/pharmacy). */
export const COUNTER_HREF = '/app/pharmacy/counter';
/** The counter with a prescription of the inbox filled in (Bill this). */
export const counterRxHref = (consultationId: string): string =>
  `${COUNTER_HREF}?rx=${encodeURIComponent(consultationId)}`;
export const billPrintHref = (saleId: string): string =>
  `/app/pharmacy/bills/${encodeURIComponent(saleId)}/print`;
/** The print page that opens the print window by itself (the counter, right after a bill is made). */
export const billAutoPrintHref = (saleId: string): string => `${billPrintHref(saleId)}?auto=1`;
