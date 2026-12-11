/** Settings of the Pharmacy print pages (one place, no number typed in a screen). */
export const pharmacyPrintConfig = {
  /** Wait before the print window opens on a page opened with ?auto=1 (the page has to be shown first). */
  autoPrintDelayMs: 400,
  /** The page margin is nothing, so the browser has no room for its own date and address lines; the sheet has its own padding. */
  noPageMarginCss: '@page { margin: 0 }',
  /** The bill and the fee receipt are 21.1 cm wide and 14.7 cm tall, landscape. */
  billPageCss: '@page { size: 211mm 147mm; margin: 0 }',
} as const;
