/**
 * The PDF copy of a typed report (made on the server with pdfkit, no outside service). One place for the page, the
 * sizes and the fixed words of the document; the hospital's name, address, contact line, footer note and logo come from
 * the hospital's own print values and picture. A4 portrait, as the hospital prints it.
 */
export const REPORT_PDF = {
  /** A4 portrait, in points (1 pt = 1/72 inch). */
  page: { width: 595.28, height: 841.89 },
  marginPt: 42,
  /** The logo is drawn inside this box (it keeps its shape). Only PNG and JPEG can be drawn. */
  logoBoxPt: { width: 120, height: 54 },
  drawableLogoTypes: ['image/png', 'image/jpeg'],
  fonts: { regular: 'Helvetica', bold: 'Helvetica-Bold' },
  sizesPt: {
    hospital: 17,
    letterhead: 9.5,
    title: 13,
    label: 9.5,
    heading: 11,
    body: 10.5,
    footer: 8.5,
  },
  lineGapPt: 3,
  /** Grey for the rules and small print (r, g, b). */
  muted: '#5b6670',
  rule: '#c9d1d8',
  labels: {
    title: 'Radiology report',
    patient: 'Patient',
    ageSex: 'Age / Sex',
    uhid: 'UHID',
    visitDate: 'Visit date',
    referredBy: 'Referred by',
    walkIn: 'Walk-in',
    scan: 'Scan',
    scanDone: 'Scan done',
    findings: 'Findings',
    impression: 'Impression',
    reportedBy: 'Reported by',
    version: 'Report version',
    page: 'Page',
    of: 'of',
  },
  genders: { MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' } as Record<string, string>,
  ageUnits: { years: 'years', months: 'months', days: 'days' },
  /** The value keys of the hospital's print values (the same ones the printed receipts use). */
  valueKeys: { address: 'header_address', contact: 'header_contact', footer: 'footer_note' },
} as const;
