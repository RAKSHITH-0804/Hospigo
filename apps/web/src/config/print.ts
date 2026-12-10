/**
 * The print designer's numbers in one place (sizes in millimetres unless the name says otherwise).
 * The API checks the limits again; these only keep the screen from offering what would be refused.
 */
/** Direct printing (no preview page): the page is loaded in a hidden frame and printed from there. */
export const directPrintConfig = {
  /** Wait after the frame has loaded, so the page has drawn (logo, fonts) before the print window opens. */
  settleMs: 700,
  /** The frame is removed this long after the print window was opened (it may still be reading it). */
  removeAfterMs: 120_000,
  /** The page must have loaded within this time, else the print is reported as failed. */
  loadTimeoutMs: 20_000,
} as const;

export const printDesignerConfig = {
  /** Boxes on one page (the API refuses more). */
  maxElements: 40,
  /** Text size of a box in points (the API refuses outside this). */
  fontMinPt: 6,
  fontMaxPt: 72,
  fontStepPt: 1,
  /** Arrow keys move the selected box by this much; with Shift by the big step; with Alt by the fine step. */
  nudgeMm: 1,
  nudgeBigMm: 5,
  nudgeFineMm: 0.1,
  /** Grid the boxes snap to while dragging (0 turns it off). */
  snapOptionsMm: [0, 1, 5] as readonly number[],
  snapDefaultMm: 1,
  /** Zoom of the page on the screen, in percent. Boxes keep their millimetres whatever the zoom. */
  zoomOptionsPct: [50, 75, 100, 125, 150, 200, 300] as readonly number[],
  zoomDefaultPct: 100,
  /** "Fit" zooms: the smallest and the largest they may give, the space left around the page,
   *  and the height kept free for the rest of the screen when the whole page is fitted. */
  fitMinPct: 25,
  fitMaxPct: 400,
  fitMarginPx: 24,
  fitPageReservePx: 220,
  /** The ruler's width in CSS pixels (1.25rem). */
  rulerPx: 20,
  /** CSS pixels in one millimetre at 100% (a CSS inch is 96 pixels). */
  pxPerMm: 96 / 25.4,
  /** Steps that can be undone. */
  historyLimit: 100,
  /** The smallest box, and the smallest line (a rule can be very thin). */
  minBoxMm: 1,
  minLineMm: 0.1,
  /** Size of the boxes a click on Add creates. */
  newTextWidthMm: 60,
  newLineWidthMm: 80,
  newLineHeightMm: 0.3,
  newLogoWidthMm: 30,
  newLogoHeightMm: 20,
  newSignatureWidthMm: 40,
  newSignatureHeightMm: 15,
  newFieldWidthMm: 80,
  /** A field box starts about this many text lines tall (a list needs more). */
  newFieldLines: 1,
  newListFieldLines: 4,
  /** Distance of a duplicate from its original. */
  duplicateOffsetMm: 5,
  /** Space between a new box and the lowest box already on the page. */
  newBoxGapMm: 2,
  /** A ruler mark every this many millimetres. */
  rulerTickMm: 10,
  /** Line height as a multiple of the font size, and millimetres per point. */
  lineFactor: 1.5,
  mmPerPt: 0.3528,
  /** Values that are lists (a box for them starts taller). */
  listFields: [
    'address',
    'lines',
    'paymentModes',
    'referenceNo',
    'vitals',
    'receptionSymptoms',
    'complaints',
    'diagnosis',
    'medicines',
    'tests',
    'advice',
    'doctorSignature',
  ] as readonly string[],
} as const;

/** Printing outside the designer. */
export const printConfig = {
  /** The patient card opens the print window this long after the page has shown (the page needs time to paint). */
  autoPrintDelayMs: 600,
} as const;

/**
 * The prescription and the patient report are printed as a flowing page (sections follow each other; a long note
 * continues on page 2). Paper comes from the hospital's template for the document (A5 by default); the margin is here.
 */
export const clinicalSheetConfig = {
  /** Used when the hospital has no usable template for the document. */
  fallbackPaperMm: { width: 148, height: 210 },
  pageMarginMm: 10,
  /** Print values (Settings, Print values) whose code puts a line in the header or the footer of both documents. */
  valueCodes: {
    address: 'header_address',
    contact: 'header_contact',
    footer: 'footer_note',
  },
  /** Handwriting on paper: the line stays this many CSS pixels thick whatever the size of the writing. */
  inkStrokePx: 1.4,
} as const;
