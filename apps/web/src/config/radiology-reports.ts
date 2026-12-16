/**
 * Radiology report files. The API is the authority on the real rules (it reads the bytes); these numbers only keep an
 * absurd upload from being read by the web server at all, and tell the file chooser what to offer.
 */
export const radiologyReportConfig = {
  /** The biggest report the API takes (bytes). Kept in step with the API limit. */
  maxBytes: 10 * 1024 * 1024,
  /** The web server refuses a request body larger than this before reading it (a little over the file limit). */
  bffMaxBodyBytes: 10 * 1024 * 1024 + 65_536,
  /** What the file chooser offers (Word .docx and PDF; the API checks the real bytes). */
  accept:
    '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  /** The only types passed on to the browser when a report is opened. */
  shownTypes: {
    'application/pdf': { extension: 'pdf', inline: true },
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
      extension: 'docx',
      inline: false,
    },
  },
} as const;

/** The typed report is printed on A4 portrait (the bill is A5 landscape); the margin is the same as the other flowing sheets. */
export const radiologyReportPrintConfig = {
  paperMm: { width: 210, height: 297 },
} as const;
