/** Pen writing (handwritten note blocks): every limit and name in one place. */
export const INK_CONFIG = {
  /** One block's strokes: at most 2 MB of JSON and 50,000 points (the database checks the size again). */
  maxBytes: 2 * 1024 * 1024,
  maxPoints: 50_000,
  maxStrokes: 5_000,
  /** Writing area limits (pixels of the writing page). */
  maxPageSize: 20_000,
  /** A conversion that is still PENDING after this long is shown as FAILED (the doctor types the text). */
  pendingStaleMs: 10 * 60 * 1000,
  /** Background conversion: one job at a time so the API stays responsive. */
  queueName: 'handwriting',
  concurrency: 1,
  jobAttempts: 1,
  removeOnCompleteCount: 200,
  removeOnFailCount: 500,
  /** One line may take at most this long to recognise (env HANDWRITING_LINE_TIMEOUT_MS overrides). */
  defaultLineTimeoutMs: 20_000,
  /** A new line starts when the next stroke begins this many line heights below the last one. */
  lineGapFactor: 0.6,
  convertedTextMaxLength: 4000,
} as const;

/** Note fields in the API words and the enum they are stored under. */
export const INK_FIELDS = {
  symptoms: { column: 'complaints', field: 'SYMPTOMS' },
  diagnosis: { column: 'diagnosis', field: 'DIAGNOSIS' },
  advice: { column: 'advice', field: 'ADVICE' },
} as const;

export type InkUrlField = keyof typeof INK_FIELDS;
export type InkColumn = (typeof INK_FIELDS)[InkUrlField]['column'];
export const INK_URL_FIELDS = Object.keys(INK_FIELDS) as InkUrlField[];

/** Room for the JSON around the strokes in a request body. */
export const INK_BODY_EXTRA_BYTES = 64 * 1024;
